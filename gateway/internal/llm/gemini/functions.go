package gemini

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func (b *contentBuilder) addToolCall(call *llm.ToolCall) error {
	args := []byte(strings.TrimSpace(call.Arguments))
	if len(args) == 0 {
		args = []byte("{}")
	}
	if !isJSONObject(args) {
		return apierr.Field("input", "Arguments of tool call %q are not a JSON object", call.ID)
	}
	b.callNames[call.ID] = call.Name
	p := part{FunctionCall: &functionCall{ID: call.ID, Name: call.Name, Args: args}}
	p.ThoughtSignature, b.signature = b.signature, ""
	b.append(roleModel, p)
	return nil
}

// addToolResult looks the function name up by call id, because Gemini matches
// responses by name as well and the canonical result only has the id.
func (b *contentBuilder) addToolResult(model string, result *llm.ToolResult) error {
	name, ok := b.callNames[result.CallID]
	if !ok {
		return apierr.Field("input", "Tool result %q does not answer any earlier tool call", result.CallID)
	}
	var text strings.Builder
	var media []part
	for _, p := range result.Parts {
		if p.Kind == llm.PartText || p.Kind == llm.PartRefusal {
			text.WriteString(p.Text)
			continue
		}
		if usesThinkingBudget(model) {
			return apierr.Field("input", "Gemini 2.x models accept only text in tool results")
		}
		encoded, _, err := b.encodePart(p)
		if err != nil {
			return err
		}
		media = append(media, encoded)
	}
	b.append(roleUser, part{FunctionResponse: &functionResponse{
		ID:       result.CallID,
		Name:     name,
		Response: responseObject(text.String(), result.Error),
		Parts:    media,
	}})
	return nil
}

// responseObject wraps a tool's text because Gemini only takes objects, using
// the "error" and "result" keys its function calling guide suggests.
func responseObject(text string, failed bool) json.RawMessage {
	raw := []byte(strings.TrimSpace(text))
	if !failed && isJSONObject(raw) {
		return raw
	}
	key := "result"
	if failed {
		key = "error"
	}
	out, _ := json.Marshal(map[string]string{key: text}) // cannot fail: only strings
	return out
}

func isJSONObject(raw []byte) bool {
	return bytes.HasPrefix(raw, []byte("{")) && json.Valid(raw)
}

func encodeTools(req *llm.Request) ([]toolSet, *toolConfig, error) {
	var tools []toolSet
	if len(req.Tools) > 0 {
		declarations := make([]functionDeclaration, 0, len(req.Tools))
		for _, t := range req.Tools {
			declarations = append(declarations, functionDeclaration{
				Name:                 t.Name,
				Description:          t.Description,
				ParametersJSONSchema: t.Parameters,
			})
		}
		tools = []toolSet{{FunctionDeclarations: declarations}}
	}
	choice, err := encodeToolChoice(req.ToolChoice, len(tools) > 0)
	return tools, choice, err
}

func encodeToolChoice(choice llm.ToolChoice, hasTools bool) (*toolConfig, error) {
	var cfg functionCallingConfig
	switch choice.Mode {
	case "":
		return nil, nil
	case llm.ToolChoiceAuto:
		cfg.Mode = "AUTO"
	case llm.ToolChoiceNone:
		cfg.Mode = "NONE"
	case llm.ToolChoiceRequired:
		cfg.Mode = "ANY"
	case llm.ToolChoiceTool:
		cfg.Mode = "ANY"
		cfg.AllowedFunctionNames = []string{choice.Name}
	default:
		return nil, apierr.Field("tool_choice", "Unsupported tool choice %q", choice.Mode)
	}
	if !hasTools {
		if cfg.Mode == "ANY" {
			return nil, apierr.Field("tool_choice", "A tool call is required but no tools are given")
		}
		return nil, nil
	}
	return &toolConfig{FunctionCallingConfig: cfg}, nil
}

// newCallID names calls of models that return none.
func newCallID() string {
	var b [12]byte
	_, _ = rand.Read(b[:]) // documented never to fail
	return "call_" + hex.EncodeToString(b[:])
}
