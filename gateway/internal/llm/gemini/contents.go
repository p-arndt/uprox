package gemini

import (
	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// dummySignature is the documented value that skips validation for function
// calls the API did not produce itself, see "FAQs" in
// https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures
const dummySignature = "skip_thought_signature_validator"

// contentBuilder collects contents, merging neighbours of one role because
// Gemini expects parallel calls and their responses grouped per turn.
type contentBuilder struct {
	contents []content
	// signature waits for the model part it belongs to.
	signature string
	callNames map[string]string
	dropped   []string
}

func encodeItems(req *llm.Request) (*content, []content, []string, error) {
	system, rest, err := splitSystem(req.Items)
	if err != nil {
		return nil, nil, nil, err
	}
	b := &contentBuilder{callNames: map[string]string{}}
	for _, item := range rest {
		if err := b.add(req.Model, item); err != nil {
			return nil, nil, nil, err
		}
	}
	b.flushSignature()
	if len(b.contents) == 0 {
		return nil, nil, nil, apierr.Field("input", "Gemini needs at least one user or assistant message")
	}
	if !usesThinkingBudget(req.Model) {
		signCurrentTurn(b.contents)
	}
	return system, b.contents, b.dropped, nil
}

// splitSystem turns the leading system messages into the system instruction.
func splitSystem(items []llm.Item) (*content, []llm.Item, error) {
	var parts []part
	for len(items) > 0 {
		m, ok := items[0].(*llm.Message)
		if !ok || m.Role != llm.RoleSystem {
			break
		}
		for _, p := range m.Parts {
			if p.Kind != llm.PartText {
				return nil, nil, apierr.Field("instructions", "Gemini accepts only text in system instructions")
			}
			if p.Text != "" {
				parts = append(parts, textPart(p.Text))
			}
		}
		items = items[1:]
	}
	if len(parts) == 0 {
		return nil, items, nil
	}
	return &content{Parts: parts}, items, nil
}

func (b *contentBuilder) add(model string, item llm.Item) error {
	switch it := item.(type) {
	case *llm.Message:
		return b.addMessage(it)
	case *llm.Reasoning:
		// Thought text is never replayed: only the signature carries state, and
		// blobs of other providers mean nothing to Gemini.
		if sig, ok := it.Blob.For(llm.FormatGemini); ok {
			b.flushSignature()
			b.signature = sig
		}
		return nil
	case *llm.ToolCall:
		return b.addToolCall(it)
	case *llm.ToolResult:
		return b.addToolResult(model, it)
	default:
		return apierr.Field("input", "Unsupported input item")
	}
}

func (b *contentBuilder) addMessage(m *llm.Message) error {
	role := roleUser
	if m.Role == llm.RoleAssistant {
		role = roleModel
	}
	for _, p := range m.Parts {
		encoded, ok, err := b.encodePart(p)
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		if role == roleModel && encoded.Text != nil {
			encoded.ThoughtSignature, b.signature = b.signature, ""
		}
		b.append(role, encoded)
	}
	return nil
}

func (b *contentBuilder) append(role string, p part) {
	if role != roleModel {
		b.flushSignature()
	}
	if n := len(b.contents); n > 0 && b.contents[n-1].Role == role {
		b.contents[n-1].Parts = append(b.contents[n-1].Parts, p)
		return
	}
	b.contents = append(b.contents, content{Role: role, Parts: []part{p}})
}

// flushSignature sends a signature that no later model part took on an empty
// text part, which is the shape Gemini itself returns it in.
func (b *contentBuilder) flushSignature() {
	if b.signature == "" {
		return
	}
	p := textPart("")
	p.ThoughtSignature, b.signature = b.signature, ""
	b.append(roleModel, p)
}

// signCurrentTurn fills in the signature Gemini 3 and later demand on the first
// function call of every step since the last real user input.
func signCurrentTurn(contents []content) {
	start := 0
	for i, c := range contents {
		if c.Role != roleUser {
			continue
		}
		for _, p := range c.Parts {
			if p.FunctionResponse == nil {
				start = i
				break
			}
		}
	}
	for _, c := range contents[start:] {
		for i := range c.Parts {
			if c.Parts[i].FunctionCall == nil {
				continue
			}
			if c.Parts[i].ThoughtSignature == "" {
				c.Parts[i].ThoughtSignature = dummySignature
			}
			break
		}
	}
}
