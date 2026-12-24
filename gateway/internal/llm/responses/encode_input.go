package responses

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// encodeInput reports whether reasoning of another origin was left out.
func encodeInput(items []llm.Item) ([]wireItem, bool, error) {
	out := make([]wireItem, 0, len(items))
	lost := false
	for _, item := range items {
		switch it := item.(type) {
		case *llm.Message:
			m, err := encodeMessage(it)
			if err != nil {
				return nil, false, err
			}
			out = append(out, m)
		case *llm.Reasoning:
			// Without state of its own OpenAI rejects a reasoning item.
			data, ok := it.Blob.For(llm.FormatResponses)
			if !ok {
				lost = true
				continue
			}
			out = append(out, reasoningItem("", it.Text, data))
		case *llm.ToolCall:
			args := orEmptyObject(it.Arguments)
			out = append(out, wireItem{Type: "function_call", CallID: it.ID, Name: it.Name, Arguments: &args})
		case *llm.ToolResult:
			out = append(out, wireItem{Type: "function_call_output", CallID: it.CallID, Output: encodeOutput(it.Parts)})
		}
	}
	return out, lost, nil
}

func orEmptyObject(args string) string {
	if args == "" {
		return "{}"
	}
	return args
}

func reasoningItem(id, text, encrypted string) wireItem {
	summary := []wirePart{}
	if text != "" {
		summary = append(summary, textPart("summary_text", text))
	}
	return wireItem{ID: id, Type: "reasoning", Summary: &summary, EncryptedContent: encrypted}
}

func encodeMessage(m *llm.Message) (wireItem, error) {
	parts := make([]wirePart, 0, len(m.Parts))
	for _, p := range m.Parts {
		if m.Role == llm.RoleAssistant {
			switch p.Kind {
			case llm.PartText:
				parts = append(parts, textPart("output_text", p.Text))
			case llm.PartRefusal:
				parts = append(parts, refusalPart(p.Text))
			default:
				return wireItem{}, apierr.Field("input", "media in assistant messages cannot be sent to this model")
			}
			continue
		}
		parts = append(parts, inputPart(p))
	}
	return wireItem{Type: "message", Role: string(m.Role), Content: &parts}, nil
}

func inputPart(p llm.Part) wirePart {
	switch p.Kind {
	case llm.PartImage:
		return wirePart{Type: "input_image", ImageURL: dataURL(p), Detail: "auto"}
	case llm.PartFile:
		if p.URL != "" {
			return wirePart{Type: "input_file", FileURL: p.URL, Filename: p.Filename}
		}
		return wirePart{Type: "input_file", FileData: dataURL(p), Filename: fileName(p)}
	case llm.PartText, llm.PartRefusal:
	}
	return textPart("input_text", p.Text)
}

// encodeOutput uses the plain string form unless a tool returned media.
func encodeOutput(parts []llm.Part) any {
	var text strings.Builder
	media := false
	for _, p := range parts {
		media = media || p.Kind == llm.PartImage || p.Kind == llm.PartFile
		text.WriteString(p.Text)
	}
	if !media {
		return text.String()
	}
	out := make([]wirePart, len(parts))
	for i, p := range parts {
		out[i] = inputPart(p)
	}
	return out
}
