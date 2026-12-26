package responses

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// openItem is the output item being streamed. A message stays open across
// consecutive text and refusal blocks, which become its content parts.
type openItem struct {
	item wireItem
	kind llm.BlockKind // of the current block
	// text collects the current block.
	text strings.Builder
	// parts are the finished content or summary parts.
	parts []wirePart
	// inPart is set while a content or summary part is open.
	inPart bool
}

func isMessage(kind llm.BlockKind) bool { return kind == llm.BlockText || kind == llm.BlockRefusal }

// snapshot returns the item with what has been collected so far.
func (o *openItem) snapshot(status string) wireItem {
	item := o.item
	parts := append([]wirePart{}, o.parts...)
	if o.inPart {
		parts = append(parts, o.part())
	}
	switch item.Type {
	case "message":
		item.Content, item.Status = &parts, status
	case "reasoning":
		item.Summary = &parts
	default:
		item.setArguments(o.text.String())
		item.Status = status
	}
	return item
}

func (o *openItem) part() wirePart {
	switch o.kind {
	case llm.BlockRefusal:
		return refusalPart(o.text.String())
	case llm.BlockReasoning:
		return textPart("summary_text", o.text.String())
	case llm.BlockText, llm.BlockToolCall:
	}
	return outputText(o.text.String())
}

func (e *streamEncoder) ref() itemRef {
	return itemRef{ItemID: e.open.item.ID, OutputIndex: len(e.response.Output)}
}

func (e *streamEncoder) addItem(kind llm.BlockKind, item wireItem) {
	e.open = &openItem{kind: kind, item: item}
	e.emit("response.output_item.added", &itemEvent{OutputIndex: len(e.response.Output), Item: item})
}

// closeItem ends the open item, if any.
func (e *streamEncoder) closeItem(status string) {
	if e.open == nil {
		return
	}
	item := e.open.snapshot(status)
	index := len(e.response.Output)
	e.response.Output = append(e.response.Output, item)
	e.open = nil
	e.emit("response.output_item.done", &itemEvent{OutputIndex: index, Item: item})
}

func (e *streamEncoder) blockStart(v llm.BlockStart) {
	if isMessage(v.Kind) && e.open != nil && e.open.item.Type == "message" {
		e.open.kind = v.Kind
		e.addContentPart()
		return
	}
	e.closeItem("completed")
	switch v.Kind {
	case llm.BlockReasoning:
		e.addItem(v.Kind, wireItem{ID: newID("rs_"), Type: "reasoning", Summary: &[]wirePart{}})
	case llm.BlockToolCall:
		e.addItem(v.Kind, callItem(e.req, v.CallID, v.Name, "in_progress"))
	default:
		e.addItem(v.Kind, wireItem{
			ID: newID("msg_"), Type: "message", Status: "in_progress",
			Role: "assistant", Content: &[]wirePart{},
		})
		e.addContentPart()
	}
}

func (e *streamEncoder) addContentPart() {
	e.open.text.Reset()
	e.open.inPart = true
	e.emit("response.content_part.added", &contentPartEvent{
		itemRef: e.ref(), ContentIndex: len(e.open.parts), Part: e.open.part(),
	})
}

func (e *streamEncoder) delta(s string) {
	o := e.open
	if o == nil || s == "" {
		return
	}
	// Reasoning opens its summary part late, so that hidden reasoning has none.
	if o.kind == llm.BlockReasoning && !o.inPart {
		o.inPart = true
		e.emit("response.reasoning_summary_part.added", &summaryPartEvent{
			itemRef: e.ref(), SummaryIndex: len(o.parts), Part: textPart("summary_text", ""),
		})
	}
	o.text.WriteString(s)
	switch o.kind {
	case llm.BlockReasoning:
		e.emit("response.reasoning_summary_text.delta", &summaryDeltaEvent{itemRef: e.ref(), SummaryIndex: len(o.parts), Delta: s})
	case llm.BlockToolCall:
		// The text is inside a JSON string, so it is sent once that is complete.
		if o.item.Type == kindCustomCall {
			return
		}
		e.emit("response.function_call_arguments.delta", &argumentsDeltaEvent{itemRef: e.ref(), Delta: s})
	case llm.BlockRefusal:
		e.emit("response.refusal.delta", &refusalDeltaEvent{itemRef: e.ref(), ContentIndex: len(o.parts), Delta: s})
	default:
		e.emit("response.output_text.delta", &textDeltaEvent{itemRef: e.ref(), ContentIndex: len(o.parts), Delta: s, Logprobs: []struct{}{}})
	}
}

func (e *streamEncoder) blockEnd(blob *llm.Blob) {
	o := e.open
	if o == nil {
		return
	}
	switch o.kind {
	case llm.BlockReasoning:
		e.endSummary()
		o.item.EncryptedContent = clientBlob(blob)
		e.closeItem("completed")
	case llm.BlockToolCall:
		if o.item.Type == kindCustomCall {
			e.endCustomCall()
			return
		}
		// A call without arguments must still hand the client valid JSON.
		if o.text.Len() == 0 {
			e.delta("{}")
		}
		e.emit("response.function_call_arguments.done", &argumentsDoneEvent{
			itemRef: e.ref(), Name: o.item.Name, Arguments: o.text.String(),
		})
		e.closeItem("completed")
	default:
		e.endContentPart()
	}
}

func (e *streamEncoder) endCustomCall() {
	input := *e.open.snapshot("completed").Input
	if input != "" {
		e.emit("response.custom_tool_call_input.delta", &argumentsDeltaEvent{itemRef: e.ref(), Delta: input})
	}
	e.emit("response.custom_tool_call_input.done", &inputDoneEvent{itemRef: e.ref(), Input: input})
	e.closeItem("completed")
}

func (e *streamEncoder) endSummary() {
	o := e.open
	if !o.inPart {
		return
	}
	index, part := len(o.parts), o.part()
	e.emit("response.reasoning_summary_text.done", &summaryDoneEvent{itemRef: e.ref(), SummaryIndex: index, Text: o.text.String()})
	e.emit("response.reasoning_summary_part.done", &summaryPartEvent{itemRef: e.ref(), SummaryIndex: index, Part: part})
	o.parts = append(o.parts, part)
	o.inPart = false
}

// endContentPart leaves the message open for a following text block.
func (e *streamEncoder) endContentPart() {
	o := e.open
	if !o.inPart {
		return
	}
	index, part := len(o.parts), o.part()
	if o.kind == llm.BlockRefusal {
		e.emit("response.refusal.done", &refusalDoneEvent{itemRef: e.ref(), ContentIndex: index, Refusal: o.text.String()})
	} else {
		e.emit("response.output_text.done", &textDoneEvent{itemRef: e.ref(), ContentIndex: index, Text: o.text.String(), Logprobs: []struct{}{}})
	}
	e.emit("response.content_part.done", &contentPartEvent{itemRef: e.ref(), ContentIndex: index, Part: part})
	o.parts = append(o.parts, part)
	o.inPart = false
}
