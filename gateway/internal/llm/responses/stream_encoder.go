package responses

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// streamEncoder builds the response object while it streams, because the final
// event repeats all of it. At most one output item is open at a time.
type streamEncoder struct {
	req      *llm.Request
	response wireResponse
	sequence int
	pending  []sse.Event
	err      error
	started  bool
	open     *openItem
}

// NewStreamEncoder returns an encoder of response.* events.
func (Codec) NewStreamEncoder(req *llm.Request) llm.StreamEncoder {
	return &streamEncoder{req: req}
}

// Encode translates one canonical event.
func (e *streamEncoder) Encode(ev llm.Event) ([]sse.Event, error) {
	switch v := ev.(type) {
	case llm.Start:
		e.start(v.ID, v.Model)
	case llm.BlockStart:
		e.start("", "")
		e.blockStart(v)
	case llm.Delta:
		e.delta(v.Text)
	case llm.BlockEnd:
		e.blockEnd(v.Blob)
	case llm.Finish:
		e.start("", "")
		e.finish(v)
	case llm.StreamError:
		e.start("", "")
		e.fail(v)
	}
	out, err := e.pending, e.err
	e.pending, e.err = nil, nil
	return out, err
}

// Close returns nothing: this format has no end marker.
func (e *streamEncoder) Close() []sse.Event { return nil }

func (e *streamEncoder) emit(kind string, ev event) {
	ev.set(kind, e.sequence)
	e.sequence++
	data, err := json.Marshal(ev)
	if err != nil {
		e.err = err
		return
	}
	e.pending = append(e.pending, sse.Event{Name: kind, Data: data})
}

func (e *streamEncoder) emitResponse(kind string) {
	e.emit(kind, &responseEvent{Response: e.response})
}

func (e *streamEncoder) start(id, model string) {
	if e.started {
		return
	}
	e.started = true
	e.response = newResponse(e.req, keepID(id, "resp_"), model)
	e.emitResponse("response.created")
	e.emitResponse("response.in_progress")
}

func (e *streamEncoder) finish(v llm.Finish) {
	e.response.finish(v.Stop, v.Usage)
	e.closeItem(e.response.Status)
	e.emitResponse("response." + e.response.Status)
}

func (e *streamEncoder) fail(v llm.StreamError) {
	// The unfinished item is part of the failed response but never completes.
	if e.open != nil {
		e.response.Output = append(e.response.Output, e.open.snapshot("incomplete"))
		e.open = nil
	}
	code := "server_error"
	if v.Type == "rate_limit_error" || v.Type == "rate_limit_exceeded" {
		code = "rate_limit_exceeded"
	}
	e.response.Status = "failed"
	e.response.Error = &wireError{Code: code, Message: v.Message}
	e.emitResponse("response.failed")
}
