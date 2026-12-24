package chat

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// messageBuilder folds canonical items into Chat messages: one assistant turn
// is one message, and media returned by tools follows the tool messages.
type messageBuilder struct {
	out       []wireMessage
	assistant *assistantTurn
	// media waits until the run of tool messages ends, because Chat requires
	// them to follow the assistant message without interruption.
	media    []wirePart
	lostBlob bool
}

type assistantTurn struct {
	text, refusal, reasoning strings.Builder
	calls                    []wireToolCall
}

func encodeMessages(items []llm.Item) ([]wireMessage, bool, error) {
	b := &messageBuilder{out: make([]wireMessage, 0, len(items))}
	for _, item := range items {
		if err := b.add(item); err != nil {
			return nil, false, err
		}
	}
	b.flushAssistant()
	b.flushMedia()
	return b.out, b.lostBlob, nil
}

func (b *messageBuilder) add(item llm.Item) error {
	switch it := item.(type) {
	case *llm.Reasoning:
		b.flushMedia()
		b.lostBlob = b.lostBlob || it.Blob != nil
		b.turn().reasoning.WriteString(it.Text)
	case *llm.ToolCall:
		b.flushMedia()
		turn := b.turn()
		turn.calls = append(turn.calls, wireToolCall{ID: it.ID, Type: "function", Function: wireFunction{
			Name: it.Name, Arguments: arguments(orEmptyObject(it.Arguments)),
		}})
	case *llm.ToolResult:
		b.flushAssistant()
		return b.addResult(it)
	case *llm.Message:
		b.flushMedia()
		if it.Role == llm.RoleAssistant {
			return b.addAssistant(it)
		}
		b.flushAssistant()
		return b.addInput(it)
	}
	return nil
}

func orEmptyObject(args string) string {
	if args == "" {
		return "{}"
	}
	return args
}

func (b *messageBuilder) turn() *assistantTurn {
	if b.assistant == nil {
		b.assistant = &assistantTurn{}
	}
	return b.assistant
}

func (b *messageBuilder) addAssistant(m *llm.Message) error {
	turn := b.turn()
	for _, p := range m.Parts {
		switch p.Kind {
		case llm.PartText:
			turn.text.WriteString(p.Text)
		case llm.PartRefusal:
			turn.refusal.WriteString(p.Text)
		default:
			return apierr.Field("messages", "media in assistant messages cannot be sent to this model")
		}
	}
	return nil
}

func (b *messageBuilder) flushAssistant() {
	t := b.assistant
	if t == nil {
		return
	}
	b.assistant = nil
	m := wireMessage{
		Role: "assistant", ReasoningContent: t.reasoning.String(),
		Refusal: t.refusal.String(), ToolCalls: t.calls,
	}
	// A turn that held only foreign reasoning state has nothing left to say.
	if t.text.Len() == 0 && m.ReasoningContent == "" && m.Refusal == "" && len(m.ToolCalls) == 0 {
		return
	}
	if t.text.Len() > 0 || len(m.ToolCalls) == 0 {
		m.Content = t.text.String()
	}
	b.out = append(b.out, m)
}

func (b *messageBuilder) addInput(m *llm.Message) error {
	parts, err := encodeParts(m.Parts)
	if err != nil {
		return err
	}
	out := wireMessage{Role: string(m.Role), Content: parts}
	if len(parts) == 1 && parts[0].Type == "text" {
		out.Content = parts[0].Text
	}
	b.out = append(b.out, out)
	return nil
}

func (b *messageBuilder) addResult(r *llm.ToolResult) error {
	parts, err := encodeParts(r.Parts)
	if err != nil {
		return err
	}
	var text strings.Builder
	for _, p := range parts {
		if p.Type == "text" {
			text.WriteString(p.Text)
			continue
		}
		b.media = append(b.media, p)
	}
	b.out = append(b.out, wireMessage{Role: "tool", ToolCallID: r.CallID, Content: text.String()})
	return nil
}

func (b *messageBuilder) flushMedia() {
	if len(b.media) == 0 {
		return
	}
	b.out = append(b.out, wireMessage{Role: "user", Content: b.media})
	b.media = nil
}

func encodeParts(parts []llm.Part) ([]wirePart, error) {
	out := make([]wirePart, 0, len(parts))
	for _, p := range parts {
		switch p.Kind {
		case llm.PartText, llm.PartRefusal:
			out = append(out, wirePart{Type: "text", Text: p.Text})
		case llm.PartImage:
			out = append(out, wirePart{Type: "image_url", ImageURL: &wireImage{URL: dataURL(p)}})
		case llm.PartFile:
			if p.URL != "" {
				return nil, apierr.Field("messages", "files by URL cannot be sent to this model; send the file data")
			}
			out = append(out, wirePart{Type: "file", File: &wireFile{Data: dataURL(p), Filename: fileName(p)}})
		}
	}
	return out, nil
}
