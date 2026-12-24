package gemini

import (
	"bytes"
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type streamDecoder struct {
	started, done bool
	// open says whether a block of kind is waiting for its end.
	open       bool
	kind       llm.BlockKind
	calledTool bool
	usage      llm.Usage
	events     []llm.Event
}

// NewStreamDecoder reads streamGenerateContent?alt=sse, where every event is a
// response holding the next fragment.
func (Codec) NewStreamDecoder() llm.StreamDecoder { return &streamDecoder{} }

func (d *streamDecoder) Decode(ev sse.Event) ([]llm.Event, error) {
	data := bytes.TrimSpace(ev.Data)
	if d.done || len(data) == 0 || string(data) == "[DONE]" {
		return nil, nil
	}
	var chunk generateResponse
	if err := json.Unmarshal(data, &chunk); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "Gemini sent an unreadable stream event")
	}
	d.events = nil
	if chunk.Error != nil {
		d.done = true
		return []llm.Event{llm.StreamError{Type: chunk.Error.Status, Message: chunk.Error.Message}}, nil
	}
	if chunk.UsageMetadata != nil {
		d.usage = chunk.UsageMetadata.canonical()
	}
	if !d.started {
		d.started = true
		d.emit(llm.Start{ID: chunk.ResponseID, Model: chunk.ModelVersion, Usage: d.usage})
	}
	if len(chunk.Candidates) == 0 {
		if chunk.PromptFeedback != nil && chunk.PromptFeedback.BlockReason != "" {
			d.finish(llm.StopFilter)
		}
		return d.events, nil
	}
	if err := d.candidate(chunk.Candidates[0]); err != nil {
		return nil, err
	}
	return d.events, nil
}

func (d *streamDecoder) candidate(c candidate) error {
	for _, p := range c.Content.Parts {
		read, ok, err := readPart(p)
		if err != nil {
			return err
		}
		d.part(read, ok)
	}
	if c.FinishReason == "" {
		return nil
	}
	stop, err := stopReason(c.FinishReason, d.calledTool)
	if err != nil {
		d.close(nil)
		d.done = true
		d.emit(llm.StreamError{Type: c.FinishReason, Message: apierr.From(err).Message})
		return nil
	}
	d.finish(stop)
	return nil
}

func (d *streamDecoder) part(p outputPart, hasContent bool) {
	if p.kind == llm.BlockReasoning {
		if hasContent {
			d.ensure(llm.BlockReasoning)
			d.emit(llm.Delta{Text: p.text})
		}
		if p.signature != "" {
			d.ensure(llm.BlockReasoning)
			d.close(signatureBlob(p.signature))
		}
		return
	}
	// A signature goes into a reasoning block that ends right before its part.
	if p.signature != "" {
		d.ensure(llm.BlockReasoning)
		d.close(signatureBlob(p.signature))
	}
	if !hasContent {
		return
	}
	if p.kind == llm.BlockToolCall {
		d.close(nil)
		d.calledTool = true
		d.emit(llm.BlockStart{Kind: llm.BlockToolCall, CallID: p.callID, Name: p.name})
		d.emit(llm.Delta{Text: p.text})
		d.emit(llm.BlockEnd{})
		return
	}
	d.ensure(llm.BlockText)
	d.emit(llm.Delta{Text: p.text})
}

// ensure leaves a block of the given kind open, closing any other one.
func (d *streamDecoder) ensure(kind llm.BlockKind) {
	if d.open && d.kind == kind {
		return
	}
	d.close(nil)
	d.open, d.kind = true, kind
	d.emit(llm.BlockStart{Kind: kind})
}

func (d *streamDecoder) close(blob *llm.Blob) {
	if !d.open {
		return
	}
	d.open = false
	d.emit(llm.BlockEnd{Blob: blob})
}

func (d *streamDecoder) finish(stop llm.StopReason) {
	d.close(nil)
	d.done = true
	d.emit(llm.Finish{Stop: stop, Usage: d.usage})
}

func (d *streamDecoder) emit(ev llm.Event) { d.events = append(d.events, ev) }

// Close fails when no finishReason arrived, since the answer is then cut off.
func (d *streamDecoder) Close() ([]llm.Event, error) {
	if d.done {
		return nil, nil
	}
	return nil, apierr.New(apierr.UpstreamUnavailable, "The Gemini stream ended before the answer was complete")
}
