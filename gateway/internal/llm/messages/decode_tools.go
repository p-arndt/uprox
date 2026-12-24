package messages

import (
	"encoding/json"
	"fmt"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type clientTool struct {
	Type           string          `json:"type"`
	Name           string          `json:"name"`
	Description    string          `json:"description"`
	InputSchema    json.RawMessage `json:"input_schema"`
	Strict         *bool           `json:"strict"`
	CacheControl   json.RawMessage `json:"cache_control"`
	DeferLoading   bool            `json:"defer_loading"`
	EagerStreaming *bool           `json:"eager_input_streaming"`
	InputExamples  json.RawMessage `json:"input_examples"`
	AllowedCallers []string        `json:"allowed_callers"`
}

// toolSet is the tools of a request and which of them the model is offered once
// the conversation's tool changes have been applied.
type toolSet struct {
	list   []llm.Tool
	hidden []bool
	index  map[string]int
}

// put declares a tool. A later definition of the same name replaces it.
func (s *toolSet) put(tool llm.Tool, hidden bool) {
	if i, ok := s.index[tool.Name]; ok {
		s.list[i], s.hidden[i] = tool, hidden
		return
	}
	if s.index == nil {
		s.index = map[string]int{}
	}
	s.index[tool.Name] = len(s.list)
	s.list, s.hidden = append(s.list, tool), append(s.hidden, hidden)
}

// offer shows or withdraws a declared tool and reports whether there is one.
func (s *toolSet) offer(name string, shown bool) bool {
	i, ok := s.index[name]
	if ok {
		s.hidden[i] = !shown
	}
	return ok
}

func (s *toolSet) offered() []llm.Tool {
	var out []llm.Tool
	for i, tool := range s.list {
		if !s.hidden[i] {
			out = append(out, tool)
		}
	}
	return out
}

func (d *requestDecoder) declaredTools(raw json.RawMessage) error {
	var list []clientTool
	if err := into("tools", raw, &list); err != nil {
		return err
	}
	for i, t := range list {
		if err := d.declare(fmt.Sprintf("tools[%d]", i), t); err != nil {
			return err
		}
	}
	return nil
}

// declare adds one definition. A deferred one stays hidden until a tool_addition
// or a tool_reference surfaces it, as it does at Anthropic.
func (d *requestDecoder) declare(param string, t clientTool) error {
	switch {
	case t.Type != "" && t.Type != "custom":
		return apierr.Field(param, "server tools are only available on Anthropic models")
	case t.Name == "":
		return apierr.Field(param+".name", "a tool needs a name")
	case isSet(t.InputSchema) && !isObject(t.InputSchema):
		return apierr.Field(param+".input_schema", "input_schema must be an object")
	case slices.ContainsFunc(t.AllowedCallers, func(c string) bool { return c != "direct" }):
		return apierr.Field(param+".allowed_callers", "programmatic tool calling is only available on Anthropic models")
	}
	d.toolHints(t)
	tool := llm.Tool{Name: t.Name, Description: t.Description, Strict: t.Strict}
	if isSet(t.InputSchema) {
		tool.Parameters = t.InputSchema
	}
	d.tools.put(tool, t.DeferLoading)
	return nil
}

// toolChange applies a tool_addition or tool_removal block of a system turn.
func (d *requestDecoder) toolChange(param string, b block) error {
	var ref struct {
		Type       string      `json:"type"`
		Name       string      `json:"name"`
		Definition *clientTool `json:"definition"`
	}
	if err := json.Unmarshal(b.Tool, &ref); err != nil {
		return apierr.Field(param+".tool", "%s.tool: a %s block needs a tool object", param, b.Type)
	}
	added := b.Type == blockToolAddition
	switch {
	case ref.Type == blockToolReference:
		if !d.tools.offer(ref.Name, added) {
			return apierr.Field(param+".tool.name", "%s.tool.name: %s names a tool that is not declared", param, b.Type)
		}
		return nil
	case ref.Type == "tool_definition" && added && ref.Definition != nil:
		return d.declare(param+".tool.definition", *ref.Definition)
	default:
		return apierr.Field(param+".tool.type", "%s.tool.type: this kind of %s is not supported for this model", param, b.Type)
	}
}

func (d *requestDecoder) toolHints(t clientTool) {
	if isSet(t.CacheControl) {
		d.hint("cache_control")
	}
	if t.EagerStreaming != nil {
		d.hint("eager_input_streaming")
	}
	if isSet(t.InputExamples) {
		d.hint("input_examples")
	}
}

func (d *requestDecoder) toolChoice(raw json.RawMessage) error {
	var c toolChoice
	if err := into("tool_choice", raw, &c); err != nil {
		return err
	}
	switch c.Type {
	case "auto":
		d.req.ToolChoice.Mode = llm.ToolChoiceAuto
	case "none":
		d.req.ToolChoice.Mode = llm.ToolChoiceNone
	case "any":
		d.req.ToolChoice.Mode = llm.ToolChoiceRequired
	case "tool":
		if c.Name == "" {
			return apierr.Field("tool_choice.name", "name is required")
		}
		d.req.ToolChoice = llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: c.Name}
	default:
		return apierr.Field("tool_choice.type", "unknown tool_choice type")
	}
	if c.DisableParallel {
		d.req.ParallelToolCalls = new(bool)
	}
	return nil
}
