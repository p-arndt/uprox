package responses

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type wireRequest struct {
	Model             string         `json:"model"`
	Input             []wireItem     `json:"input"`
	Tools             []wireTool     `json:"tools,omitempty"`
	ToolChoice        any            `json:"tool_choice,omitempty"`
	ParallelToolCalls *bool          `json:"parallel_tool_calls,omitempty"`
	MaxOutputTokens   *int           `json:"max_output_tokens,omitempty"`
	Temperature       *float64       `json:"temperature,omitempty"`
	TopP              *float64       `json:"top_p,omitempty"`
	Reasoning         *wireReasoning `json:"reasoning,omitempty"`
	Text              *wireText      `json:"text,omitempty"`
	Stream            bool           `json:"stream,omitempty"`
	Store             bool           `json:"store"`
	Include           []string       `json:"include"`
}

// minOutputTokens is the smallest max_output_tokens OpenAI accepts. Clients
// probe models with a limit of one token.
const minOutputTokens = 16

// EncodeRequest builds a Responses body for a provider. It always asks for a
// stateless answer, with reasoning state in the response itself. Stop sequences
// are left out; see LocalStop.
func (Codec) EncodeRequest(req *llm.Request) ([]byte, []string, error) {
	if req.Seed != nil {
		return nil, nil, apierr.Field("seed", "this model does not support a seed")
	}
	// Both are honoured by the body itself.
	dropped := slices.DeleteFunc(slices.Clone(req.Hints), func(h string) bool { return h == "store" || h == "include" })
	input, lostBlob, err := encodeInput(req.Items)
	if err != nil {
		return nil, nil, err
	}
	if lostBlob {
		dropped = append(dropped, "reasoning")
	}
	if slices.ContainsFunc(req.Items, isFailedResult) {
		dropped = append(dropped, "is_error")
	}
	reasoning, lostEffort := fitReasoning(req.Model, encodeReasoning(req.Reasoning))
	if lostEffort {
		dropped = append(dropped, "reasoning.effort")
	}
	out := wireRequest{
		Model:           req.Model,
		Input:           input,
		MaxOutputTokens: atLeast(req.MaxOutputTokens, minOutputTokens),
		Temperature:     unlessDefault(req.Temperature),
		TopP:            unlessDefault(req.TopP),
		Reasoning:       reasoning,
		Text:            encodeText(req.Output),
		Stream:          req.Stream,
		Include:         []string{encryptedContent},
	}
	// Providers reject tool settings that come without tools.
	if len(req.Tools) > 0 {
		out.Tools = encodeTools(req.Tools)
		out.ToolChoice = encodeChoice(req.ToolChoice)
		out.ParallelToolCalls = req.ParallelToolCalls
	}
	body, err := json.Marshal(out)
	return body, dropped, err
}

func atLeast(n *int, floor int) *int {
	if n == nil {
		return nil
	}
	v := max(*n, floor)
	return &v
}

// unlessDefault leaves out a sampling value of 1, the API's default, because
// some models reject the parameter whatever its value.
func unlessDefault(v *float64) *float64 {
	if v == nil || *v == 1 {
		return nil
	}
	return v
}

func isFailedResult(item llm.Item) bool {
	r, ok := item.(*llm.ToolResult)
	return ok && r.Error
}

func encodeTools(tools []llm.Tool) []wireTool {
	out := make([]wireTool, len(tools))
	for i, t := range tools {
		out[i] = encodeTool(t)
	}
	return out
}

func encodeTool(t llm.Tool) wireTool {
	parameters := t.Parameters
	if parameters == nil {
		parameters = json.RawMessage(`{"type":"object","properties":{}}`)
	}
	// Strict is sent always: this format defaults to true, the others to false.
	return wireTool{
		Type: "function", Name: t.Name, Description: t.Description,
		Parameters: parameters, Strict: t.Strict != nil && *t.Strict,
	}
}

func encodeChoice(c llm.ToolChoice) any {
	switch c.Mode {
	case "":
		return nil
	case llm.ToolChoiceAuto, llm.ToolChoiceNone, llm.ToolChoiceRequired:
		return c.Mode
	case llm.ToolChoiceTool:
		return wireNamedChoice{Type: "function", Name: c.Name}
	}
	return nil
}

func encodeReasoning(r *llm.ReasoningConfig) *wireReasoning {
	if r == nil {
		return nil
	}
	out := wireReasoning{Effort: string(effortFor(r))}
	if r.IncludeText && out.Effort != string(llm.EffortNone) {
		out.Summary = "auto"
	}
	if out == (wireReasoning{}) {
		return nil
	}
	return &out
}

func encodeText(f *llm.OutputFormat) *wireText {
	switch {
	case f == nil:
		return nil
	case f.Schema == nil:
		return &wireText{Format: wireFormat{Type: "json_object"}}
	}
	name := f.Name
	if name == "" {
		name = "response"
	}
	return &wireText{Format: wireFormat{Type: "json_schema", Name: name, Schema: f.Schema, Strict: f.Strict}}
}
