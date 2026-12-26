package messages

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type upstreamRequest struct {
	Model         string            `json:"model"`
	MaxTokens     int               `json:"max_tokens"`
	System        []block           `json:"system,omitempty"`
	Messages      []upstreamMessage `json:"messages"`
	Tools         []upstreamTool    `json:"tools,omitempty"`
	ToolChoice    *toolChoice       `json:"tool_choice,omitempty"`
	Thinking      *thinking         `json:"thinking,omitempty"`
	OutputConfig  *outputConfig     `json:"output_config,omitempty"`
	Temperature   *float64          `json:"temperature,omitempty"`
	TopP          *float64          `json:"top_p,omitempty"`
	StopSequences []string          `json:"stop_sequences,omitempty"`
	Stream        bool              `json:"stream,omitempty"`
}

type upstreamMessage struct {
	Role    llm.Role `json:"role"`
	Content []block  `json:"content"`
}

type upstreamTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"input_schema"`
	Strict      bool            `json:"strict,omitempty"`
}

// EncodeRequest builds a request for Anthropic. The caller must have filled in
// MaxOutputTokens, which Anthropic requires.
func (Codec) EncodeRequest(req *llm.Request) ([]byte, []string, error) {
	if req.MaxOutputTokens == nil {
		return nil, nil, apierr.New(apierr.Internal, "No output token limit is known for this model")
	}
	c := capabilitiesOf(req.Model)
	plan := planThinking(c, req, *req.MaxOutputTokens)
	out := upstreamRequest{
		Model:         req.Model,
		MaxTokens:     *req.MaxOutputTokens,
		Thinking:      plan.thinking,
		StopSequences: req.Stop,
		Stream:        req.Stream,
	}
	var err error
	if out.System, out.Messages, err = encodeItems(req.Items); err != nil {
		return nil, nil, err
	}
	if out.Temperature, out.TopP, err = sampling(c, plan.on, req); err != nil {
		return nil, nil, err
	}
	if out.ToolChoice, err = encodeToolChoice(c, plan, req); err != nil {
		return nil, nil, err
	}
	out.OutputConfig = encodeOutputConfig(plan.effort, req.Output)
	if req.Output != nil && !isSet(req.Output.Schema) {
		out.System = append(out.System, block{Type: blockText, Text: str(jsonInstruction)})
	}
	out.Tools = encodeTools(req.Tools)

	body, err := json.Marshal(out)
	if err != nil {
		// Only a malformed schema from the client can make this fail.
		return nil, nil, apierr.Wrap(apierr.InvalidRequest, err, "A JSON schema in the request is malformed")
	}
	dropped := slices.Clone(req.Hints)
	if req.Seed != nil {
		dropped = append(dropped, "seed")
	}
	if plan.dropped {
		dropped = append(dropped, "reasoning")
	}
	return body, dropped, nil
}

func encodeTools(tools []llm.Tool) []upstreamTool {
	var out []upstreamTool
	for _, t := range tools {
		schema := t.Parameters
		if !isSet(schema) {
			schema = json.RawMessage(`{"type":"object","properties":{}}`)
		}
		out = append(out, upstreamTool{
			Name:        t.Name,
			Description: t.Description,
			InputSchema: schema,
			Strict:      t.Strict != nil && *t.Strict,
		})
	}
	return out
}

func encodeToolChoice(c capabilities, plan thinkingPlan, req *llm.Request) (*toolChoice, error) {
	serial := req.ParallelToolCalls != nil && !*req.ParallelToolCalls && len(req.Tools) > 0
	var out toolChoice
	switch req.ToolChoice.Mode {
	case llm.ToolChoiceNone:
		return &toolChoice{Type: "none"}, nil
	case llm.ToolChoiceRequired:
		out.Type = "any"
	case llm.ToolChoiceTool:
		out = toolChoice{Type: "tool", Name: req.ToolChoice.Name}
	case llm.ToolChoiceAuto:
		out.Type = "auto"
	default:
		if !serial {
			return nil, nil
		}
		out.Type = "auto"
	}
	if out.Type != "auto" {
		if c.noForcedTool {
			return nil, apierr.Field("tool_choice", "this model does not support forcing a tool call")
		}
		if plan.thinking != nil && plan.thinking.Type == "enabled" {
			return nil, apierr.Field("tool_choice", "this model cannot force a tool call while thinking")
		}
	}
	out.DisableParallel = serial
	return &out, nil
}

// jsonInstruction stands in for a JSON mode without a schema. Structured outputs
// need every key listed, and the newest models refuse a forced tool.
const jsonInstruction = "Answer with one valid JSON object and nothing else. Do not write any text before or after it, " +
	"and do not put it in a Markdown code block. This applies to your answer, not to tool calls."

func encodeOutputConfig(effort llm.Effort, format *llm.OutputFormat) *outputConfig {
	out := outputConfig{Effort: effort}
	if format != nil && isSet(format.Schema) {
		out.Format = &outputFormat{Type: "json_schema", Schema: format.Schema}
	}
	if out.Effort == "" && out.Format == nil {
		return nil
	}
	return &out
}
