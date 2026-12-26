package responses

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Custom tools and namespaces exist only in this format. For every provider
// they become plain functions; the names in the request's tool list say how to
// turn the calls back.

const (
	kindFunctionCall = "function_call"
	kindCustomCall   = "custom_tool_call"
)

// customParameters is the schema that stands in for free text input.
const customParameters = `{"type":"object","properties":{"input":{"type":"string","description":"The complete input as plain text"}},"required":["input"],"additionalProperties":false}`

func flatName(namespace, name string) string {
	if namespace == "" {
		return name
	}
	return namespace + "__" + name
}

func decodeCustomTool(t object) (llm.Tool, error) {
	tool := llm.Tool{Custom: true, Parameters: json.RawMessage(customParameters)}
	if err := t.decodeAll([]target{{"name", &tool.Name}, {"description", &tool.Description}}); err != nil {
		return llm.Tool{}, err
	}
	// Such descriptions tell the model not to use JSON, which is wrong here.
	note := "Pass the whole text in the parameter \"input\"."
	if raw := t.take("format"); raw != nil {
		f, err := parseObject(raw, t.name("format"))
		if err != nil {
			return llm.Tool{}, err
		}
		var kind, syntax, definition string
		if err := f.decodeAll([]target{{"type", &kind}, {"syntax", &syntax}, {"definition", &definition}}); err != nil {
			return llm.Tool{}, err
		}
		switch kind {
		case "text":
		case "grammar":
			note += " The text must match this " + syntax + " grammar:\n" + definition
		default:
			return llm.Tool{}, apierr.Field(f.name("type"), "unknown tool input format")
		}
		if err := f.done(); err != nil {
			return llm.Tool{}, err
		}
	}
	if tool.Description != "" {
		tool.Description += "\n\n"
	}
	tool.Description += note
	return tool, nil
}

func decodeNamespace(t object, hints *[]string) ([]llm.Tool, error) {
	var name, description string
	var members []json.RawMessage
	if err := t.decodeAll([]target{{"name", &name}, {"description", &description}, {"tools", &members}}); err != nil {
		return nil, err
	}
	if name == "" {
		return nil, apierr.Field(t.name("name"), "name is required")
	}
	var out []llm.Tool
	for i, raw := range members {
		m, err := parseObject(raw, element(t.name("tools"), i))
		if err != nil {
			return nil, err
		}
		tool, err := decodeTool(m, hints)
		if err != nil {
			return nil, err
		}
		tool.Namespace, tool.Name = name, flatName(name, tool.Name)
		out = append(out, tool)
	}
	if len(out) > 0 && description != "" {
		out[0].Description = "About all tools whose name starts with " + flatName(name, "") + ": " + description + "\n\n" + out[0].Description
	}
	return out, t.done()
}

// checkNames refuses two tools with one name where a call could then not be
// turned back into what the client expects.
func checkNames(tools []llm.Tool) error {
	seen := make(map[string]llm.Tool, len(tools))
	for _, t := range tools {
		if other, ok := seen[t.Name]; ok && (t.Custom || other.Custom || t.Namespace != other.Namespace) {
			return apierr.Field("tools", "two tools have the same name after translation")
		}
		seen[t.Name] = t
	}
	return nil
}

// customArguments wraps free text input for the function that stands in for a
// custom tool.
func customArguments(input string) string {
	raw, _ := json.Marshal(map[string]string{"input": input}) // cannot fail: only strings
	return string(raw)
}

// customInput is the reverse. Arguments that were cut off by the output limit
// yield what there is of the text.
func customInput(arguments string) string {
	for _, end := range []string{"", `"}`} {
		var in struct {
			Input *string `json:"input"`
		}
		if json.Unmarshal([]byte(arguments+end), &in) == nil && in.Input != nil {
			return *in.Input
		}
	}
	return arguments
}

func toolNamed(req *llm.Request, name string) llm.Tool {
	if req != nil {
		if i := slices.IndexFunc(req.Tools, func(t llm.Tool) bool { return t.Name == name }); i >= 0 {
			return req.Tools[i]
		}
	}
	return llm.Tool{Name: name}
}

// callItem describes a tool call the way the client declared the tool.
func callItem(req *llm.Request, callID, name, status string) wireItem {
	tool := toolNamed(req, name)
	item := wireItem{
		ID: newID("fc_"), Type: kindFunctionCall, Status: status,
		CallID: callID, Name: name, Namespace: tool.Namespace,
	}
	if tool.Namespace != "" {
		item.Name = name[len(flatName(tool.Namespace, "")):]
	}
	if tool.Custom {
		item.ID, item.Type = newID("ctc_"), kindCustomCall
	}
	item.setArguments("")
	return item
}

func (it *wireItem) setArguments(arguments string) {
	if it.Type == kindCustomCall {
		input := ""
		if arguments != "" {
			input = customInput(arguments)
		}
		it.Input = &input
		return
	}
	it.Arguments = &arguments
}
