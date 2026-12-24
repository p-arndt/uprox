package chat

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type wireRequest struct {
	Model             string              `json:"model"`
	Messages          []wireMessage       `json:"messages"`
	Tools             []wireTool          `json:"tools,omitempty"`
	ToolChoice        any                 `json:"tool_choice,omitempty"`
	ParallelToolCalls *bool               `json:"parallel_tool_calls,omitempty"`
	MaxTokens         *int                `json:"max_completion_tokens,omitempty"`
	Temperature       *float64            `json:"temperature,omitempty"`
	TopP              *float64            `json:"top_p,omitempty"`
	Stop              []string            `json:"stop,omitempty"`
	Seed              *int64              `json:"seed,omitempty"`
	ReasoningEffort   llm.Effort          `json:"reasoning_effort,omitempty"`
	ResponseFormat    *wireResponseFormat `json:"response_format,omitempty"`
	Stream            bool                `json:"stream,omitempty"`
	StreamOptions     *wireStreamOptions  `json:"stream_options,omitempty"`
}

type wireStreamOptions struct {
	IncludeUsage bool `json:"include_usage"`
}

type wireTool struct {
	Type     string         `json:"type"`
	Function wireDefinition `json:"function"`
}

type wireDefinition struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
	Strict      *bool           `json:"strict,omitempty"`
}

type wireNamedChoice struct {
	Type     string `json:"type"`
	Function struct {
		Name string `json:"name"`
	} `json:"function"`
}

type wireResponseFormat struct {
	Type   string      `json:"type"`
	Schema *wireSchema `json:"json_schema,omitempty"`
}

type wireSchema struct {
	Name   string          `json:"name"`
	Schema json.RawMessage `json:"schema"`
	Strict *bool           `json:"strict,omitempty"`
}

// EncodeRequest builds a Chat Completions body for a provider.
func (Codec) EncodeRequest(req *llm.Request) ([]byte, []string, error) {
	// An explicit store:false is honoured by never asking the provider to store.
	dropped := slices.DeleteFunc(slices.Clone(req.Hints), func(h string) bool { return h == "store" })
	messages, lostBlob, err := encodeMessages(req.Items)
	if err != nil {
		return nil, nil, err
	}
	if lostBlob {
		dropped = append(dropped, "reasoning")
	}
	if slices.ContainsFunc(req.Items, isFailedResult) {
		dropped = append(dropped, "is_error")
	}
	out := wireRequest{
		Model:           req.Model,
		Messages:        messages,
		MaxTokens:       req.MaxOutputTokens,
		Temperature:     req.Temperature,
		TopP:            req.TopP,
		Stop:            req.Stop,
		Seed:            req.Seed,
		ReasoningEffort: effortFor(req.Reasoning),
		ResponseFormat:  encodeFormat(req.Output),
		Stream:          req.Stream,
	}
	if req.Stream {
		out.StreamOptions = &wireStreamOptions{IncludeUsage: true}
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

func isFailedResult(item llm.Item) bool {
	r, ok := item.(*llm.ToolResult)
	return ok && r.Error
}

func encodeTools(tools []llm.Tool) []wireTool {
	out := make([]wireTool, len(tools))
	for i, t := range tools {
		out[i] = wireTool{Type: "function", Function: wireDefinition{
			Name: t.Name, Description: t.Description, Parameters: t.Parameters, Strict: t.Strict,
		}}
	}
	return out
}

func encodeChoice(c llm.ToolChoice) any {
	switch c.Mode {
	case "":
		return nil
	case llm.ToolChoiceAuto, llm.ToolChoiceNone, llm.ToolChoiceRequired:
		return c.Mode
	case llm.ToolChoiceTool:
		named := wireNamedChoice{Type: "function"}
		named.Function.Name = c.Name
		return named
	}
	return nil
}

func encodeFormat(f *llm.OutputFormat) *wireResponseFormat {
	switch {
	case f == nil:
		return nil
	case f.Schema == nil:
		return &wireResponseFormat{Type: "json_object"}
	}
	name := f.Name
	if name == "" {
		name = "response"
	}
	return &wireResponseFormat{Type: "json_schema", Schema: &wireSchema{Name: name, Schema: f.Schema, Strict: f.Strict}}
}
