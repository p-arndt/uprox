package messages

import (
	"encoding/json"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type upstreamEvent struct {
	Type    string `json:"type"`
	Message *struct {
		ID    string     `json:"id"`
		Model string     `json:"model"`
		Usage *wireUsage `json:"usage"`
	} `json:"message"`
	ContentBlock *block           `json:"content_block"`
	Delta        eventDelta       `json:"delta"`
	Usage        *wireUsage       `json:"usage"`
	Error        *streamErrorBody `json:"error"`
}

type eventDelta struct {
	streamDelta
	StopReason   string `json:"stop_reason"`
	StopSequence string `json:"stop_sequence"`
}

// openBlock is the content block being streamed. A skipped block has no
// canonical form.
type openBlock struct {
	open, skipped, redacted bool
	kind                    llm.BlockKind
	signature               strings.Builder
	data, startInput        string
	sawInput                bool
}

type streamDecoder struct {
	block    openBlock
	usage    wireUsage
	stop     string
	sequence string
	done     bool
}

// Decode turns one event of Anthropic's stream into canonical events. Unknown
// event types are ignored, as the API may add more.
func (d *streamDecoder) Decode(ev sse.Event) ([]llm.Event, error) {
	if d.done {
		return nil, nil
	}
	var in upstreamEvent
	if err := json.Unmarshal(ev.Data, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable stream event")
	}
	kind := in.Type
	if kind == "" {
		kind = ev.Name
	}
	switch kind {
	case eventMessageStart:
		return d.start(&in), nil
	case eventBlockStart:
		return d.blockStart(in.ContentBlock), nil
	case eventBlockDelta:
		return d.delta(&in.Delta), nil
	case eventBlockStop:
		return d.blockStop(true), nil
	case eventMessageDelta:
		d.usage.merge(in.Usage)
		if in.Delta.StopReason != "" {
			d.stop, d.sequence = in.Delta.StopReason, in.Delta.StopSequence
		}
	case eventMessageStop:
		return d.finish(), nil
	case eventError:
		d.done = true
		failure := llm.StreamError{Type: "api_error", Message: "The provider reported an error"}
		if in.Error != nil {
			failure = llm.StreamError{Type: in.Error.Type, Message: in.Error.Message}
		}
		return []llm.Event{failure}, nil
	}
	return nil, nil
}

// Close finishes a stream that lost only its message_stop.
func (d *streamDecoder) Close() ([]llm.Event, error) {
	switch {
	case d.done:
		return nil, nil
	case d.stop != "":
		return d.finish(), nil
	default:
		return nil, apierr.New(apierr.UpstreamUnavailable, "The provider's stream ended early")
	}
}

func (d *streamDecoder) start(in *upstreamEvent) []llm.Event {
	if in.Message == nil {
		return nil
	}
	d.usage.merge(in.Message.Usage)
	return []llm.Event{llm.Start{ID: in.Message.ID, Model: in.Message.Model, Usage: d.usage.canonical()}}
}

func (d *streamDecoder) blockStart(b *block) []llm.Event {
	// Strict tool calls can be left open when another block is never announced
	// as finished.
	out := d.blockStop(false)
	d.block = openBlock{open: true}
	if b == nil {
		d.block.skipped = true
		return out
	}
	var first string
	switch b.Type {
	case blockText:
		d.block.kind, first = llm.BlockText, deref(b.Text)
	case blockThinking:
		d.block.kind, first = llm.BlockReasoning, deref(b.Thinking)
		d.block.signature.WriteString(deref(b.Signature))
	case blockRedactedThinking:
		d.block.kind, d.block.redacted, d.block.data = llm.BlockReasoning, true, b.Data
	case blockToolUse:
		d.block.kind, d.block.startInput = llm.BlockToolCall, "{}"
		if isObject(b.Input) {
			d.block.startInput = string(b.Input)
		}
		return append(out, llm.BlockStart{Kind: llm.BlockToolCall, CallID: b.ID, Name: b.Name})
	default:
		d.block.skipped = true
		return out
	}
	out = append(out, llm.BlockStart{Kind: d.block.kind})
	if first != "" {
		out = append(out, llm.Delta{Text: first})
	}
	return out
}

func (d *streamDecoder) delta(in *eventDelta) []llm.Event {
	if !d.block.open || d.block.skipped {
		return nil
	}
	var text string
	switch {
	case in.Type == deltaText && d.block.kind == llm.BlockText:
		text = deref(in.Text)
	case in.Type == deltaThinking && d.block.kind == llm.BlockReasoning:
		text = deref(in.Thinking)
	case in.Type == deltaSignature && d.block.kind == llm.BlockReasoning:
		d.block.signature.WriteString(deref(in.Signature))
	case in.Type == deltaInputJSON && d.block.kind == llm.BlockToolCall:
		text = deref(in.PartialJSON)
		d.block.sawInput = d.block.sawInput || text != ""
	}
	if text == "" {
		return nil
	}
	return []llm.Event{llm.Delta{Text: text}}
}

// blockStop closes the open block. complete is false when the provider never
// closed it, so that cut off arguments are not passed off as an empty object.
func (d *streamDecoder) blockStop(complete bool) []llm.Event {
	b := &d.block
	if !b.open {
		return nil
	}
	b.open = false
	if b.skipped {
		return nil
	}
	var out []llm.Event
	if b.kind == llm.BlockToolCall && !b.sawInput && complete {
		out = append(out, llm.Delta{Text: b.startInput})
	}
	end := llm.BlockEnd{}
	switch {
	case b.redacted:
		end.Blob = redactedBlob(b.data)
	case b.kind == llm.BlockReasoning:
		end.Blob = signatureBlob(b.signature.String())
	}
	return append(out, end)
}

func (d *streamDecoder) finish() []llm.Event {
	out := d.blockStop(false)
	d.done = true
	end := llm.Finish{Stop: decodeStop(d.stop), Usage: d.usage.canonical()}
	if end.Stop == llm.StopSequence {
		end.Sequence = d.sequence
	}
	return append(out, end)
}
