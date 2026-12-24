package chat

import (
	"encoding/json"
	"fmt"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func decodeMessages(o object, req *llm.Request) error {
	var messages []json.RawMessage
	if err := o.decode("messages", &messages); err != nil {
		return err
	}
	if len(messages) == 0 {
		return apierr.Field("messages", "messages must be a non-empty array")
	}
	for i, raw := range messages {
		m, err := parseObject(raw, fmt.Sprintf("messages[%d]", i))
		if err != nil {
			return err
		}
		if err := decodeMessage(m, req); err != nil {
			return err
		}
		m.hint(&req.Hints, "name", "cache_control")
		if err := m.done(); err != nil {
			return err
		}
	}
	return nil
}

func decodeMessage(m object, req *llm.Request) error {
	var role string
	if err := m.decode("role", &role); err != nil {
		return err
	}
	switch role {
	case "system", "developer":
		return appendMessage(m, req, llm.RoleSystem)
	case "user":
		return appendMessage(m, req, llm.RoleUser)
	case "assistant":
		return decodeAssistant(m, req)
	case "tool":
		return decodeToolMessage(m, req)
	}
	return apierr.Field(m.name("role"), "unsupported message role")
}

func appendMessage(m object, req *llm.Request, role llm.Role) error {
	parts, err := decodeContent(m.take("content"), m.name("content"), &req.Hints)
	if err != nil {
		return err
	}
	if len(parts) == 0 {
		return apierr.Field(m.name("content"), "content is required")
	}
	req.Items = append(req.Items, &llm.Message{Role: role, Parts: parts})
	return nil
}

func decodeToolMessage(m object, req *llm.Request) error {
	result := &llm.ToolResult{}
	if err := m.decode("tool_call_id", &result.CallID); err != nil {
		return err
	}
	if result.CallID == "" {
		return apierr.Field(m.name("tool_call_id"), "tool_call_id is required")
	}
	parts, err := decodeContent(m.take("content"), m.name("content"), &req.Hints)
	if err != nil {
		return err
	}
	result.Parts = parts
	req.Items = append(req.Items, result)
	return nil
}

// decodeAssistant splits one Chat message into the reasoning, message and tool
// call items it stands for.
func decodeAssistant(m object, req *llm.Request) error {
	var reasoning, alias, refusal string
	var annotations []json.RawMessage
	var calls []json.RawMessage
	if err := m.decodeAll([]target{
		{"reasoning_content", &reasoning}, {"reasoning", &alias},
		{"refusal", &refusal}, {"annotations", &annotations}, {"tool_calls", &calls},
	}); err != nil {
		return err
	}
	if reasoning == "" {
		reasoning = alias
	}
	if reasoning != "" {
		req.Items = append(req.Items, &llm.Reasoning{Text: reasoning})
	}
	if len(annotations) > 0 {
		req.Hints = append(req.Hints, "annotations")
	}
	parts, err := decodeContent(m.take("content"), m.name("content"), &req.Hints)
	if err != nil {
		return err
	}
	if refusal != "" {
		parts = append(parts, llm.Part{Kind: llm.PartRefusal, Text: refusal})
	}
	if len(parts) > 0 {
		req.Items = append(req.Items, &llm.Message{Role: llm.RoleAssistant, Parts: parts})
	}
	for i, raw := range calls {
		call, err := decodeToolCall(raw, fmt.Sprintf("%s[%d]", m.name("tool_calls"), i))
		if err != nil {
			return err
		}
		req.Items = append(req.Items, call)
	}
	return nil
}

func decodeToolCall(raw json.RawMessage, path string) (*llm.ToolCall, error) {
	o, err := parseObject(raw, path)
	if err != nil {
		return nil, err
	}
	call := &llm.ToolCall{}
	var kind string
	if err := o.decodeAll([]target{{"id", &call.ID}, {"type", &kind}}); err != nil {
		return nil, err
	}
	if kind != "" && kind != "function" {
		return nil, apierr.Field(o.name("type"), "only function tool calls can be translated")
	}
	fn, err := parseObject(o.take("function"), o.name("function"))
	if err != nil {
		return nil, err
	}
	if err := fn.decodeAll([]target{{"name", &call.Name}, {"arguments", &call.Arguments}}); err != nil {
		return nil, err
	}
	if call.ID == "" || call.Name == "" {
		return nil, apierr.Field(path, "tool calls need an id and a function name")
	}
	o.ignore("index")
	if err := fn.done(); err != nil {
		return nil, err
	}
	return call, o.done()
}
