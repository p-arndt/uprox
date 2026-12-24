package chat

import (
	"encoding/json"
	"fmt"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func decodeTools(o object, req *llm.Request) error {
	var tools []json.RawMessage
	if err := o.decode("tools", &tools); err != nil {
		return err
	}
	for i, raw := range tools {
		t, err := parseObject(raw, fmt.Sprintf("tools[%d]", i))
		if err != nil {
			return err
		}
		tool, err := decodeTool(t, &req.Hints)
		if err != nil {
			return err
		}
		req.Tools = append(req.Tools, tool)
	}
	return nil
}

func decodeTool(t object, hints *[]string) (llm.Tool, error) {
	var kind string
	if err := t.decode("type", &kind); err != nil {
		return llm.Tool{}, err
	}
	if kind != "function" {
		return llm.Tool{}, apierr.Field("tools", "only function tools can be translated; hosted tools need a provider that runs them")
	}
	fn, err := parseObject(t.take("function"), t.name("function"))
	if err != nil {
		return llm.Tool{}, err
	}
	var tool llm.Tool
	var params map[string]json.RawMessage
	raw := fn.take("parameters")
	if raw != nil && json.Unmarshal(raw, &params) != nil {
		return llm.Tool{}, apierr.Field(fn.name("parameters"), "parameters must be a JSON schema object")
	}
	tool.Parameters = raw
	if err := fn.decodeAll([]target{{"name", &tool.Name}, {"description", &tool.Description}, {"strict", &tool.Strict}}); err != nil {
		return llm.Tool{}, err
	}
	if tool.Name == "" {
		return llm.Tool{}, apierr.Field(fn.name("name"), "name is required")
	}
	t.hint(hints, "cache_control")
	if err := fn.done(); err != nil {
		return llm.Tool{}, err
	}
	return tool, t.done()
}

func decodeToolChoice(o object, req *llm.Request) error {
	for _, legacy := range []string{"functions", "function_call"} {
		if o.take(legacy) != nil {
			return apierr.Field(legacy, "%s is deprecated; use tools and tool_choice", legacy)
		}
	}
	raw := o.take("tool_choice")
	if raw == nil {
		return nil
	}
	var mode string
	if json.Unmarshal(raw, &mode) == nil {
		switch m := llm.ToolChoiceMode(mode); m {
		case llm.ToolChoiceAuto, llm.ToolChoiceNone, llm.ToolChoiceRequired:
			req.ToolChoice.Mode = m
			return nil
		case llm.ToolChoiceTool: // only valid in object form
		}
		return apierr.Field("tool_choice", "unknown tool_choice")
	}
	var named struct {
		Type     string
		Function struct{ Name string }
	}
	if json.Unmarshal(raw, &named) != nil || named.Type != "function" || named.Function.Name == "" {
		return apierr.Field("tool_choice", "tool_choice must be a mode or name one function")
	}
	req.ToolChoice = llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: named.Function.Name}
	return nil
}

func decodeOutput(o object, req *llm.Request) error {
	raw := o.take("response_format")
	if raw == nil {
		return nil
	}
	f, err := parseObject(raw, "response_format")
	if err != nil {
		return err
	}
	var kind string
	if err := f.decode("type", &kind); err != nil {
		return err
	}
	switch kind {
	case "text":
	case "json_object":
		req.Output = &llm.OutputFormat{}
	case "json_schema":
		if err := decodeSchema(f, req); err != nil {
			return err
		}
	default:
		return apierr.Field("response_format.type", "unknown response format")
	}
	return f.done()
}

func decodeSchema(f object, req *llm.Request) error {
	s, err := parseObject(f.take("json_schema"), f.name("json_schema"))
	if err != nil {
		return err
	}
	out := &llm.OutputFormat{Schema: s.take("schema")}
	if err := s.decodeAll([]target{{"name", &out.Name}, {"strict", &out.Strict}}); err != nil {
		return err
	}
	if out.Schema == nil {
		return apierr.Field(s.name("schema"), "schema is required")
	}
	if s.take("description") != nil {
		req.Hints = append(req.Hints, "response_format.json_schema.description")
	}
	req.Output = out
	return s.done()
}
