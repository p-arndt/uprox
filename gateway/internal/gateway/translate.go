package gateway

import (
	"errors"
	"fmt"
	"io"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/chat"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
	"github.com/p-arndt/uprox/gateway/internal/llm/jsonmode"
	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
	"github.com/p-arndt/uprox/gateway/internal/llm/responses"
	"github.com/p-arndt/uprox/gateway/internal/llm/stopseq"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

func clientCodec(f llm.Format) (llm.ClientCodec, error) {
	switch f {
	case llm.FormatResponses:
		return responses.Codec{}, nil
	case llm.FormatMessages:
		return messages.Codec{}, nil
	case llm.FormatChat:
		return chat.Codec{}, nil
	case llm.FormatGemini:
	}
	return nil, fmt.Errorf("no client codec for format %q", f)
}

func upstreamCodec(f llm.Format) (llm.UpstreamCodec, error) {
	switch f {
	case llm.FormatResponses:
		return responses.Codec{}, nil
	case llm.FormatMessages:
		return messages.Codec{}, nil
	case llm.FormatChat:
		return chat.Codec{}, nil
	case llm.FormatGemini:
		return gemini.Codec{}, nil
	}
	return nil, fmt.Errorf("no upstream codec for format %q", f)
}

// convertWith translates a complete answer.
func convertWith(from llm.UpstreamCodec, to llm.ClientCodec, req *llm.Request) func([]byte) (converted, error) {
	return func(body []byte) (converted, error) {
		resp, err := from.DecodeResponse(body)
		if err != nil {
			return converted{}, fmt.Errorf("decode: %w", err)
		}
		if stopseq.Needed(from, req) {
			stopseq.Apply(resp, req.Stop)
		}
		if jsonmode.Needed(from, req) {
			jsonmode.Apply(resp)
		}
		out, err := to.EncodeResponse(req, resp)
		if err != nil {
			return converted{}, fmt.Errorf("encode: %w", err)
		}
		u, known := toUsage(resp.Usage)
		return converted{body: out, usage: usage.Single(u), known: known}, nil
	}
}

// toUsage treats all zeros as "not reported": no real answer has an empty prompt.
func toUsage(u llm.Usage) (domain.Usage, bool) {
	if u == (llm.Usage{}) {
		return domain.Usage{}, false
	}
	return domain.Usage{
		Input: &u.Input, Output: &u.Output,
		CacheRead: &u.CacheRead, CacheWrite: &u.CacheWrite, CacheWriteLong: &u.CacheWriteLong,
	}, true
}

// translator turns one provider stream into one client stream.
type translator struct {
	dec llm.StreamDecoder
	enc llm.StreamEncoder
	res streamResult
	// closed is true once the encoder has produced its last events.
	closed bool
}

func newTranslator(from llm.UpstreamCodec, to llm.ClientCodec, req *llm.Request) *translator {
	t := &translator{dec: from.NewStreamDecoder(), enc: to.NewStreamEncoder(req)}
	if stopseq.Needed(from, req) {
		t.dec = stopseq.NewDecoder(t.dec, req.Stop)
	}
	if jsonmode.Needed(from, req) {
		t.dec = jsonmode.NewDecoder(t.dec)
	}
	return t
}

func (t *translator) run(body io.Reader, out *sink) streamResult {
	err := t.pump(sse.NewReader(body), out)
	if err != nil && !errors.Is(err, errClientGone) && !t.closed {
		// The encoder knows which blocks are open, so it can end the stream in
		// a way that the client's SDK understands.
		events, encodeErr := t.enc.Encode(llm.StreamError{Type: "api_error", Message: "The provider's answer broke off"})
		if encodeErr == nil && send(out, append(events, t.enc.Close()...)) == nil {
			out.closed = true
		}
	}
	t.res.err = err
	return t.res
}

// pump translates until the answer has ended. It does not wait for the provider
// to close the connection, because the client does not either.
func (t *translator) pump(events *sse.Reader, out *sink) error {
	for !t.closed {
		ev, err := events.Next()
		if errors.Is(err, io.EOF) {
			rest, err := t.dec.Close()
			if err != nil {
				return fmt.Errorf("decode: %w", err)
			}
			if err := t.forward(rest, out); err != nil || t.closed {
				return err
			}
			return errIncomplete
		}
		if err != nil {
			return err
		}
		decoded, err := t.dec.Decode(ev)
		if err != nil {
			return fmt.Errorf("decode: %w", err)
		}
		if err := t.forward(decoded, out); err != nil {
			return err
		}
	}
	return nil
}

func (t *translator) forward(events []llm.Event, out *sink) error {
	var encoded []sse.Event
	for _, ev := range events {
		t.watch(ev)
		next, err := t.enc.Encode(ev)
		if err != nil {
			return fmt.Errorf("encode: %w", err)
		}
		encoded = append(encoded, next...)
		if t.res.failed || t.res.ended {
			encoded = append(encoded, t.enc.Close()...)
			t.closed = true
			break
		}
	}
	return send(out, encoded)
}

// watch keeps the figures the accounting needs.
func (t *translator) watch(ev llm.Event) {
	switch ev := ev.(type) {
	case llm.Start:
		t.observe(ev.Usage)
	case llm.Delta:
		t.res.text += len(ev.Text)
	case llm.Finish:
		t.res.ended = true
		t.res.final = t.observe(ev.Usage)
	case llm.StreamError:
		t.res.failed = true
	}
}

func (t *translator) observe(u llm.Usage) bool {
	reported, ok := toUsage(u)
	if ok {
		t.res.usage, t.res.known = usage.Single(reported), true
	}
	return ok
}

func send(out *sink, events []sse.Event) error {
	var buf []byte
	for _, ev := range events {
		buf = sse.Append(buf, ev)
	}
	return out.send(buf)
}
