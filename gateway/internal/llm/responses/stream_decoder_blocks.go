package responses

import (
	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// block handles the events between the opening and the final response.
func (d *streamDecoder) block(in *upstreamEvent) ([]llm.Event, error) {
	switch in.Type {
	case "response.output_item.added":
		return d.itemAdded(in)
	case "response.content_part.added":
		return d.partAdded(in)
	case "response.output_text.delta":
		return d.delta(in.OutputIndex, llm.BlockText, in.Delta)
	case "response.refusal.delta":
		d.refused = true
		return d.delta(in.OutputIndex, llm.BlockRefusal, in.Delta)
	case "response.reasoning_summary_text.delta", "response.reasoning_text.delta":
		return d.delta(in.OutputIndex, llm.BlockReasoning, in.Delta)
	case "response.reasoning_summary_part.added":
		if d.open && d.kind == llm.BlockReasoning && d.sent {
			return []llm.Event{llm.Delta{Text: "\n\n"}}, nil
		}
	case "response.function_call_arguments.delta":
		return d.delta(in.OutputIndex, llm.BlockToolCall, in.Delta)
	case "response.function_call_arguments.done":
		if d.open && d.kind == llm.BlockToolCall && d.index == in.OutputIndex && !d.sent {
			return d.delta(in.OutputIndex, llm.BlockToolCall, in.Arguments)
		}
	case "response.content_part.done":
		if d.open && d.index == in.OutputIndex && (d.kind == llm.BlockText || d.kind == llm.BlockRefusal) {
			return d.end(nil), nil
		}
	case "response.output_item.done":
		return d.itemDone(in)
	}
	return nil, nil
}

// begin opens a block. Within one item a new block ends the previous one; a
// block of another item while one is open would interleave, which this format
// does not do.
func (d *streamDecoder) begin(index int, start llm.BlockStart) ([]llm.Event, error) {
	if d.open && d.index != index {
		return nil, apierr.New(apierr.UpstreamUnavailable, "The provider interleaved output items")
	}
	out := append(d.start(nil), d.end(nil)...)
	d.open, d.index, d.kind, d.sent = true, index, start.Kind, false
	d.calledTool = d.calledTool || start.Kind == llm.BlockToolCall
	d.refused = d.refused || start.Kind == llm.BlockRefusal
	return append(out, start), nil
}

func (d *streamDecoder) end(blob *llm.Blob) []llm.Event {
	if !d.open {
		return nil
	}
	d.open = false
	return []llm.Event{llm.BlockEnd{Blob: blob}}
}

func (d *streamDecoder) delta(index int, kind llm.BlockKind, text string) ([]llm.Event, error) {
	var out []llm.Event
	if !d.open || d.index != index || d.kind != kind {
		// A tool call cannot be opened from a delta: it would have no name.
		if kind == llm.BlockToolCall {
			return nil, apierr.New(apierr.UpstreamUnavailable, "The provider sent arguments for an unknown call")
		}
		events, err := d.begin(index, llm.BlockStart{Kind: kind})
		if err != nil {
			return nil, err
		}
		out = events
	}
	if text == "" {
		return out, nil
	}
	d.sent = true
	return append(out, llm.Delta{Text: text}), nil
}

func (d *streamDecoder) itemAdded(in *upstreamEvent) ([]llm.Event, error) {
	if in.Item == nil {
		return nil, nil
	}
	switch in.Item.Type {
	case "reasoning":
		return d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockReasoning})
	case "function_call":
		return d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockToolCall, CallID: in.Item.callID(), Name: in.Item.Name})
	}
	return nil, nil
}

func (d *streamDecoder) partAdded(in *upstreamEvent) ([]llm.Event, error) {
	if in.Part == nil {
		return nil, nil
	}
	switch in.Part.Type {
	case "output_text":
		return d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockText})
	case "refusal":
		return d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockRefusal})
	}
	return nil, nil
}

// itemDone ends the item and fills in whatever a provider did not stream.
func (d *streamDecoder) itemDone(in *upstreamEvent) ([]llm.Event, error) {
	item := in.Item
	if item == nil {
		return nil, nil
	}
	current := d.open && d.index == in.OutputIndex
	var out []llm.Event
	var text string
	var blob *llm.Blob
	switch item.Type {
	case "reasoning":
		text, blob = item.reasoningText(), llm.UnwrapBlob(item.EncryptedContent, llm.FormatResponses)
		if !current {
			events, err := d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockReasoning})
			if err != nil {
				return nil, err
			}
			out = events
		}
	case "function_call":
		text = item.Arguments
		if !current {
			events, err := d.begin(in.OutputIndex, llm.BlockStart{Kind: llm.BlockToolCall, CallID: item.callID(), Name: item.Name})
			if err != nil {
				return nil, err
			}
			out = events
		}
	default:
		if !current {
			return nil, nil
		}
	}
	if !d.sent && text != "" {
		out = append(out, llm.Delta{Text: text})
	}
	return append(out, d.end(blob)...), nil
}
