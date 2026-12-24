package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
)

// streamResult is what a finished stream leaves behind.
type streamResult struct {
	usage usage.Report
	known bool
	text  int // bytes of generated text
	// final is false when usage may still have grown.
	final bool
	// ended is true when the provider finished the answer.
	ended bool
	// failed is true when the provider reported an error inside the stream.
	failed bool
	// err is why reading stopped before the final event reached the client.
	err error
}

var (
	// errClientGone reports that nobody is reading the stream any more.
	errClientGone = errors.New("client is gone")
	// errIncomplete reports a stream that simply stopped.
	errIncomplete = errors.New("stream ended without its final event")
)

func (s *Service) streamReply(ctx context.Context, c *call, a *attempt, resp *http.Response) *Reply {
	header := replyHeaders(resp.Header)
	contentType := header.Get("Content-Type")
	a.decorate(header)
	return &Reply{Status: resp.StatusCode, Header: header, Stream: func(w StreamWriter) error {
		defer s.Metrics.StreamStarted()()
		defer func() { _ = resp.Body.Close() }()
		out := &sink{w: w, now: s.now, keep: a.cacheKey != ""}
		var res streamResult
		if a.plan.translated() {
			stop := out.keepAlive(s.KeepAlive, signOfLife(c.Format))
			res = a.plan.stream().run(resp.Body, out)
			stop()
			if res.err == nil {
				drain(resp.Body)
			}
		} else {
			res = passThrough(resp.Body, out, a.plan)
		}
		o := s.streamOutcome(ctx, c, a, resp.StatusCode, res, out)
		s.record(ctx, c, o)
		if o.status == domain.StatusOK && res.ended {
			s.store(ctx, c, a, o, resp.StatusCode, contentType, out.kept())
		}
		if res.err == nil || ctx.Err() != nil || errors.Is(res.err, errClientGone) {
			return nil
		}
		s.Log.WarnContext(ctx, "provider stream broke off", "request_id", c.ID,
			"connection", a.target.Connection.Slug, "error", res.err)
		if out.closed {
			return nil
		}
		return apierr.Wrap(apierr.UpstreamUnavailable, res.err, "The provider's answer broke off")
	}}
}

func (s *Service) streamOutcome(ctx context.Context, c *call, a *attempt, code int, res streamResult, out *sink) outcome {
	o := outcome{status: domain.StatusOK, code: code, streamed: true}
	if !out.firstAt.IsZero() {
		o.firstByte = c.elapsed(out.firstAt)
	}
	switch {
	case errors.Is(res.err, errClientGone) || ctx.Err() != nil && res.err != nil:
		o.status, o.code, o.detail = domain.StatusError, statusClientClosed, "client closed the stream"
	case res.err != nil:
		o.status, o.code, o.detail = domain.StatusError, http.StatusBadGateway, "stream broke off"
	case res.failed:
		o.status, o.detail = domain.StatusError, "provider error in the stream"
	}
	if !res.failed || res.known || res.text > 0 {
		a.bill(&o, res.usage, res.known, res.final, delivery{text: res.text, cut: res.err != nil})
	}
	return o
}

// drain reads what follows the final event, normally nothing, because only a
// body read to its end gives the connection back for the next request.
func drain(body io.ReadCloser) {
	timer := time.AfterFunc(time.Second, func() { _ = body.Close() })
	defer timer.Stop()
	_, _ = io.Copy(io.Discard, io.LimitReader(body, 64<<10))
}

// passThrough copies events byte for byte while a tap reads them.
func passThrough(body io.Reader, out *sink, p *plan) streamResult {
	tap := usage.NewTap(p.format, gemini.NativeUsage)
	events := newEventReader(body)
	delivered := false
	var err error
	for {
		var raw, data []byte
		if raw, data, err = events.next(); err != nil {
			break
		}
		if data != nil {
			// Read before writing, so that a client that leaves right here is
			// still billed for what the event says.
			tap.Observe(data)
		}
		if p.hideUsage && isUsageChunk(data) {
			continue
		}
		if err = out.send(raw); err != nil {
			break
		}
		delivered = tap.Ended() || tap.Failed()
	}
	res := streamResult{text: tap.Text(), final: tap.Final(), ended: tap.Ended(), failed: tap.Failed()}
	res.usage, res.known = tap.Usage()
	switch {
	case delivered:
		// Clients hang up as soon as they have the final event.
	case !errors.Is(err, io.EOF):
		res.err = err
	case !tap.Complete():
		res.err = errIncomplete
	}
	return res
}

// isUsageChunk recognises the extra chunk that stream_options.include_usage
// asks for. Other chunks without choices, such as Azure's prompt filter
// results, carry no usage.
func isUsageChunk(data []byte) bool {
	if !bytes.Contains(data, []byte(`"usage"`)) {
		return false
	}
	var chunk struct {
		Choices []json.RawMessage `json:"choices"`
		Usage   *json.RawMessage  `json:"usage"`
	}
	return json.Unmarshal(data, &chunk) == nil && len(chunk.Choices) == 0 && chunk.Usage != nil
}

// copyReply streams an answer without looking at it.
func (s *Service) copyReply(ctx context.Context, c *call, a *attempt, resp *http.Response) *Reply {
	header := replyHeaders(resp.Header)
	if v := resp.Header.Get("Content-Length"); v != "" {
		header.Set("Content-Length", v)
	}
	return &Reply{Status: resp.StatusCode, Header: header, Stream: func(w StreamWriter) error {
		defer func() { _ = resp.Body.Close() }()
		out := &sink{w: w, now: s.now}
		_, err := io.Copy(out, resp.Body)
		o := s.streamOutcome(ctx, c, a, resp.StatusCode, streamResult{err: err}, out)
		o.streamed = false
		s.record(ctx, c, o)
		if err != nil {
			// The headers promised a complete file, so the connection must not
			// end as if it were one.
			return ErrTruncated
		}
		return nil
	}}
}

// ErrTruncated asks the HTTP layer to break the connection, because the body is
// incomplete and has no way to say so.
var ErrTruncated = errors.New("response body is incomplete")
