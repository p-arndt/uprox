package responses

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
	var tool llm.Tool
	var params map[string]json.RawMessage
	tool.Parameters = t.take("parameters")
	if tool.Parameters != nil && json.Unmarshal(tool.Parameters, &params) != nil {
		return llm.Tool{}, apierr.Field(t.name("parameters"), "parameters must be a JSON schema object")
	}
	if err := t.decodeAll([]target{{"name", &tool.Name}, {"description", &tool.Description}, {"strict", &tool.Strict}}); err != nil {
		return llm.Tool{}, err
	}
	if tool.Name == "" {
		return llm.Tool{}, apierr.Field(t.name("name"), "name is required")
	}
	t.hint(hints, "cache_control")
	return tool, t.done()
}

func decodeToolChoice(o object, req *llm.Request) error {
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
	var named struct{ Type, Name string }
	if json.Unmarshal(raw, &named) != nil || named.Type != "function" || named.Name == "" {
		return apierr.Field("tool_choice", "tool_choice must be a mode or name one function")
	}
	req.ToolChoice = llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: named.Name}
	return nil
}
