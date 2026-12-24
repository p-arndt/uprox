package messages

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type streamEncoder struct {
	model string
	index int
	// open and announced differ for reasoning: whether it becomes a thinking or
	// a redacted_thinking block is only known at its first delta or its end.
	open, announced bool
	kind            llm.BlockKind
	sawInput        bool
	calledTool      bool
	out             []sse.Event
	err             error
}

// Encode turns one canonical event into Messages stream events.
func (e *streamEncoder) Encode(ev llm.Event) ([]sse.Event, error) {
	e.out = nil
	switch ev := ev.(type) {
	case llm.Start:
		e.start(ev)
	case llm.BlockStart:
		e.blockStart(ev)
	case llm.Delta:
		e.delta(ev.Text)
	case llm.BlockEnd:
		e.blockEnd(ev.Blob)
	case llm.Finish:
		e.finish(ev)
	case llm.StreamError:
		e.fail(ev)
	}
	if e.err != nil {
		return nil, apierr.Wrap(apierr.Internal, e.err, "Internal gateway error")
	}
	return e.out, nil
}

// Close adds nothing: a Messages stream has no trailer.
func (e *streamEncoder) Close() []sse.Event { return nil }

func (e *streamEncoder) emit(name string, fields map[string]any) {
	fields["type"] = name
	data, err := json.Marshal(fields)
	if err != nil {
		e.err = err
		return
	}
	e.out = append(e.out, sse.Event{Name: name, Data: data})
}

func (e *streamEncoder) start(ev llm.Start) {
	model := ev.Model
	if model == "" {
		model = e.model
	}
	e.emit(eventMessageStart, map[string]any{"message": wireResponse{
		ID:      messageID(ev.ID),
		Type:    "message",
		Role:    llm.RoleAssistant,
		Model:   model,
		Content: []block{},
		Usage:   usageFrom(ev.Usage),
	}})
}

func (e *streamEncoder) blockStart(ev llm.BlockStart) {
	e.blockEnd(nil)
	e.open, e.kind, e.sawInput = true, ev.Kind, false
	switch ev.Kind {
	case llm.BlockReasoning:
	case llm.BlockToolCall:
		e.calledTool = true
		e.announce(block{Type: blockToolUse, ID: ev.CallID, Name: ev.Name, Input: json.RawMessage("{}")})
	default:
		e.announce(block{Type: blockText, Text: str("")})
	}
}

func (e *streamEncoder) announce(b block) {
	e.announced = true
	e.emit(eventBlockStart, map[string]any{"index": e.index, "content_block": b})
}

func (e *streamEncoder) announceThinking() {
	if !e.announced {
		e.announce(block{Type: blockThinking, Thinking: str(""), Signature: str("")})
	}
}

func (e *streamEncoder) delta(text string) {
	if !e.open || text == "" {
		return
	}
	var d streamDelta
	switch e.kind {
	case llm.BlockReasoning:
		e.announceThinking()
		d = streamDelta{Type: deltaThinking, Thinking: &text}
	case llm.BlockToolCall:
		e.sawInput = true
		d = streamDelta{Type: deltaInputJSON, PartialJSON: &text}
	default:
		d = streamDelta{Type: deltaText, Text: &text}
	}
	e.blockDelta(d)
}

func (e *streamEncoder) blockDelta(d streamDelta) {
	e.emit(eventBlockDelta, map[string]any{"index": e.index, "delta": d})
}

func (e *streamEncoder) blockEnd(blob *llm.Blob) {
	if !e.open {
		return
	}
	switch e.kind {
	case llm.BlockReasoning:
		data, native := blob.For(llm.FormatMessages)
		if !e.announced && native && blob.Kind == blobKindRedacted {
			e.announce(block{Type: blockRedactedThinking, Data: data})
		} else {
			e.announceThinking()
			e.blockDelta(streamDelta{Type: deltaSignature, Signature: str(signatureFor(blob))})
		}
	case llm.BlockToolCall:
		if !e.sawInput {
			e.blockDelta(streamDelta{Type: deltaInputJSON, PartialJSON: str("{}")})
		}
	case llm.BlockText, llm.BlockRefusal:
	}
	e.emit(eventBlockStop, map[string]any{"index": e.index})
	e.open, e.announced = false, false
	e.index++
}

func (e *streamEncoder) finish(ev llm.Finish) {
	e.blockEnd(nil)
	e.emit(eventMessageDelta, map[string]any{
		"delta": map[string]any{"stop_reason": encodeStop(ev.Stop, e.calledTool), "stop_sequence": sequenceFor(ev.Stop, ev.Sequence)},
		"usage": usageFrom(ev.Usage),
	})
	e.emit(eventMessageStop, map[string]any{})
}

// fail passes on a failure. Clients decide about retries by the error type, so
// only Anthropic's own types are kept.
func (e *streamEncoder) fail(ev llm.StreamError) {
	kind := "api_error"
	if slices.Contains([]string{
		"invalid_request_error", "authentication_error", "billing_error", "permission_error",
		"not_found_error", "request_too_large", "rate_limit_error", "timeout_error", "overloaded_error",
	}, ev.Type) {
		kind = ev.Type
	}
	e.emit(eventError, map[string]any{"error": streamErrorBody{Type: kind, Message: ev.Message}})
}
