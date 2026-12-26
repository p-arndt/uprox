package responses

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func decodeInstructions(o object, req *llm.Request) error {
	var instructions string
	if err := o.decode("instructions", &instructions); err != nil {
		return err
	}
	if instructions != "" {
		req.Items = append(req.Items, &llm.Message{Role: llm.RoleSystem, Parts: []llm.Part{{Kind: llm.PartText, Text: instructions}}})
	}
	return nil
}

func decodeInput(o object, req *llm.Request) error {
	raw := o.take("input")
	if raw == nil {
		return nil
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		if text != "" {
			req.Items = append(req.Items, &llm.Message{Role: llm.RoleUser, Parts: []llm.Part{{Kind: llm.PartText, Text: text}}})
		}
		return nil
	}
	var list []json.RawMessage
	if err := json.Unmarshal(raw, &list); err != nil {
		return apierr.Field("input", "input must be a string or an array of items")
	}
	for i, element := range list {
		item, err := parseObject(element, fmt.Sprintf("input[%d]", i))
		if err != nil {
			return err
		}
		if err := decodeItem(item, req); err != nil {
			return err
		}
	}
	return nil
}

func decodeItem(o object, req *llm.Request) error {
	var kind string
	if err := o.decode("type", &kind); err != nil {
		return err
	}
	var item llm.Item
	var err error
	switch kind {
	case "", "message":
		item, err = decodeMessage(o, &req.Hints)
	case kindFunctionCall, kindCustomCall:
		item, err = decodeToolCall(o, kind == kindCustomCall)
	case "function_call_output", "custom_tool_call_output":
		item, err = decodeFunctionOutput(o, &req.Hints)
	case "reasoning":
		item, err = decodeReasoningItem(o)
	case "item_reference":
		return errStored(o.name("type"))
	default:
		return apierr.Field(o.name("type"), "this input item type cannot be translated")
	}
	if err != nil {
		return err
	}
	// Echoed output items carry ids and states that mean nothing without storage.
	o.ignore("id", "status")
	o.hint(&req.Hints, "phase", "cache_control")
	if item != nil {
		req.Items = append(req.Items, item)
	}
	return o.done()
}

func decodeMessage(o object, hints *[]string) (llm.Item, error) {
	var role string
	if err := o.decode("role", &role); err != nil {
		return nil, err
	}
	msg := &llm.Message{Role: llm.Role(role)}
	switch role {
	case "developer":
		msg.Role = llm.RoleSystem
	case "system", "user", "assistant":
	default:
		return nil, apierr.Field(o.name("role"), "unsupported message role")
	}
	parts, err := decodeContent(o.take("content"), o.name("content"), hints)
	if err != nil {
		return nil, err
	}
	if len(parts) == 0 {
		// An answer can be empty, and clients echo it as it was.
		if msg.Role == llm.RoleAssistant {
			return nil, nil
		}
		return nil, apierr.Field(o.name("content"), "content is required")
	}
	msg.Parts = parts
	return msg, nil
}

func decodeToolCall(o object, custom bool) (llm.Item, error) {
	call := &llm.ToolCall{}
	var name, namespace, input string
	targets := []target{{"call_id", &call.ID}, {"name", &name}, {"namespace", &namespace}}
	if custom {
		targets = append(targets, target{"input", &input})
	} else {
		targets = append(targets, target{"arguments", &call.Arguments})
	}
	if err := o.decodeAll(targets); err != nil {
		return nil, err
	}
	if call.ID == "" || name == "" {
		return nil, apierr.Field(o.name("call_id"), "tool calls need a call_id and a name")
	}
	call.Name = flatName(namespace, name)
	if custom {
		call.Arguments = customArguments(input)
	}
	if raw := o.take("caller"); raw != nil {
		var caller struct{ Type string }
		if json.Unmarshal(raw, &caller) != nil || caller.Type != "direct" {
			return nil, apierr.Field(o.name("caller"), "only direct function calls can be translated")
		}
	}
	return call, nil
}

func decodeFunctionOutput(o object, hints *[]string) (llm.Item, error) {
	result := &llm.ToolResult{}
	if err := o.decode("call_id", &result.CallID); err != nil {
		return nil, err
	}
	if result.CallID == "" {
		return nil, apierr.Field(o.name("call_id"), "call_id is required")
	}
	raw := o.take("output")
	if raw == nil {
		return nil, apierr.Field(o.name("output"), "output is required")
	}
	parts, err := decodeContent(raw, o.name("output"), hints)
	result.Parts = parts
	// The name repeats that of the call.
	o.ignore("caller", "name")
	return result, err
}

func decodeReasoningItem(o object) (llm.Item, error) {
	var summary, content []struct{ Type, Text string }
	var encrypted string
	if err := o.decodeAll([]target{{"summary", &summary}, {"content", &content}, {"encrypted_content", &encrypted}}); err != nil {
		return nil, err
	}
	// Both lists describe the same thinking; the summary is what OpenAI shows.
	if len(summary) == 0 {
		summary = content
	}
	texts := make([]string, 0, len(summary))
	for _, s := range summary {
		texts = append(texts, s.Text)
	}
	return &llm.Reasoning{
		Text: strings.Join(texts, "\n\n"),
		Blob: llm.UnwrapBlob(encrypted, llm.FormatResponses),
	}, nil
}
