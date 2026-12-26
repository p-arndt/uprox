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
		t, err := parseObject(raw, element("tools", i))
		if err != nil {
			return err
		}
		if string(t.fields["type"]) == `"namespace"` {
			t.ignore("type")
			members, err := decodeNamespace(t, &req.Hints)
			if err != nil {
				return err
			}
			req.Tools = append(req.Tools, members...)
			req.ToolEcho = append(req.ToolEcho, raw)
			continue
		}
		tool, err := decodeTool(t, &req.Hints)
		if err != nil {
			return err
		}
		if !tool.Custom {
			// Clients expect the defaults to be filled in.
			if raw, err = json.Marshal(encodeTool(tool)); err != nil {
				return apierr.Wrap(apierr.InvalidRequest, err, "A JSON schema in the request is malformed")
			}
		}
		req.Tools = append(req.Tools, tool)
		req.ToolEcho = append(req.ToolEcho, raw)
	}
	return checkNames(req.Tools)
}

func element(path string, i int) string { return fmt.Sprintf("%s[%d]", path, i) }

func decodeTool(t object, hints *[]string) (llm.Tool, error) {
	var kind string
	if err := t.decode("type", &kind); err != nil {
		return llm.Tool{}, err
	}
	var tool llm.Tool
	var err error
	switch kind {
	case "function":
		tool, err = decodeFunction(t)
	case "custom":
		tool, err = decodeCustomTool(t)
	default:
		err = apierr.Field("tools", "%.50q tools cannot be translated for this model; only function and custom tools can", kind)
	}
	if err != nil {
		return llm.Tool{}, err
	}
	if tool.Name == "" {
		return llm.Tool{}, apierr.Field(t.name("name"), "name is required")
	}
	t.hint(hints, "cache_control")
	return tool, t.done()
}

func decodeFunction(t object) (llm.Tool, error) {
	var tool llm.Tool
	var params map[string]json.RawMessage
	tool.Parameters = t.take("parameters")
	if tool.Parameters != nil && json.Unmarshal(tool.Parameters, &params) != nil {
		return llm.Tool{}, apierr.Field(t.name("parameters"), "parameters must be a JSON schema object")
	}
	err := t.decodeAll([]target{{"name", &tool.Name}, {"description", &tool.Description}, {"strict", &tool.Strict}})
	return tool, err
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
	var named struct{ Type, Name, Namespace string }
	if json.Unmarshal(raw, &named) != nil || named.Type != "function" && named.Type != "custom" || named.Name == "" {
		return apierr.Field("tool_choice", "tool_choice must be a mode or name one tool")
	}
	req.ToolChoice = llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: flatName(named.Namespace, named.Name)}
	return nil
}
