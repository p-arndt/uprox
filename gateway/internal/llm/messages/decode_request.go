package messages

import (
	"encoding/json"
	"maps"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// requestDecoder collects one canonical request from a client body.
type requestDecoder struct {
	req    llm.Request
	tools  toolSet
	effort llm.Effort
	think  *thinking
}

// DecodeRequest reads a Messages request body.
func (Codec) DecodeRequest(body []byte) (*llm.Request, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(body, &fields); err != nil || fields == nil {
		return nil, apierr.New(apierr.InvalidRequest, "The request body is not a JSON object")
	}
	d := &requestDecoder{}
	// Sorted, so that the same body always yields the same error and hint order.
	for _, name := range slices.Sorted(maps.Keys(fields)) {
		if !isSet(fields[name]) || name == "system" || name == "messages" {
			continue
		}
		if err := d.field(name, fields[name]); err != nil {
			return nil, err
		}
	}
	if err := d.conversation(fields["system"], fields["messages"]); err != nil {
		return nil, err
	}
	if d.req.Model == "" {
		return nil, apierr.Field("model", "model is required")
	}
	if d.req.MaxOutputTokens == nil {
		return nil, apierr.Field("max_tokens", "max_tokens is required")
	}
	d.req.Tools = d.tools.offered()
	d.req.Reasoning = reasoningConfig(d.think, d.effort)
	return &d.req, nil
}

func (d *requestDecoder) field(name string, raw json.RawMessage) error {
	switch name {
	case "model":
		return into(name, raw, &d.req.Model)
	case "max_tokens":
		if err := into(name, raw, &d.req.MaxOutputTokens); err != nil {
			return err
		}
		if *d.req.MaxOutputTokens < 1 {
			return apierr.Field(name, "max_tokens must be at least 1")
		}
	case "stream":
		return into(name, raw, &d.req.Stream)
	case "stop_sequences":
		return into(name, raw, &d.req.Stop)
	case "temperature":
		return into(name, raw, &d.req.Temperature)
	case "top_p":
		return into(name, raw, &d.req.TopP)
	case "tools":
		return d.declaredTools(raw)
	case "tool_choice":
		return d.toolChoice(raw)
	case "thinking":
		return d.thinking(raw)
	case "output_config":
		return d.outputConfig(raw)
	case "output_format":
		return d.outputFormat(name, raw)
	case "cache_control", "metadata", "service_tier", "context_management", "speed", "diagnostics":
		d.hint(name)
	case "mcp_servers":
		var servers []json.RawMessage
		if err := into(name, raw, &servers); err != nil {
			return err
		}
		if len(servers) > 0 {
			return apierr.Field(name, "MCP servers are only available on Anthropic models")
		}
	default:
		// Anthropic's own wording: clients such as Claude Code read the field
		// name from it and retry without the field.
		return apierr.Field(name, "%s: Extra inputs are not permitted", name)
	}
	return nil
}

func (d *requestDecoder) thinking(raw json.RawMessage) error {
	var t thinking
	if err := into("thinking", raw, &t); err != nil {
		return err
	}
	switch t.Type {
	case "enabled", "adaptive", "disabled", "between_tools":
		d.think = &t
		return nil
	default:
		return apierr.Field("thinking.type", "unknown thinking type")
	}
}

func (d *requestDecoder) outputConfig(raw json.RawMessage) error {
	var fields map[string]json.RawMessage
	if err := into("output_config", raw, &fields); err != nil {
		return err
	}
	for _, name := range slices.Sorted(maps.Keys(fields)) {
		value := fields[name]
		if !isSet(value) {
			continue
		}
		var err error
		switch name {
		case "effort":
			err = d.setEffort("output_config.effort", value)
		case "format":
			err = d.outputFormat("output_config.format", value)
		case "task_budget":
			d.hint("output_config.task_budget")
		default:
			err = apierr.Field("output_config."+name, "output_config.%s is not supported for this model", name)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (d *requestDecoder) setEffort(param string, raw json.RawMessage) error {
	var effort llm.Effort
	if err := into(param, raw, &effort); err != nil {
		return err
	}
	switch effort {
	case llm.EffortLow, llm.EffortMedium, llm.EffortHigh, llm.EffortXHigh, llm.EffortMax:
		d.effort = effort
		return nil
	default:
		return apierr.Field(param, "unknown effort level")
	}
}

func (d *requestDecoder) outputFormat(param string, raw json.RawMessage) error {
	var f outputFormat
	if err := into(param, raw, &f); err != nil {
		return err
	}
	if f.Type != "json_schema" || !isObject(f.Schema) {
		return apierr.Field(param, "%s must be a json_schema with a schema object", param)
	}
	d.req.Output = &llm.OutputFormat{Schema: f.Schema}
	return nil
}

func (d *requestDecoder) hint(name string) {
	if !slices.Contains(d.req.Hints, name) {
		d.req.Hints = append(d.req.Hints, name)
	}
}

// reasoningConfig merges thinking and effort. Text is wanted when the client
// would get readable thinking from Anthropic: models with adaptive thinking
// omit it unless asked, budgeted thinking returns it unless told not to.
func reasoningConfig(t *thinking, effort llm.Effort) *llm.ReasoningConfig {
	if t == nil {
		if effort == "" {
			return nil
		}
		return &llm.ReasoningConfig{Effort: effort}
	}
	switch t.Type {
	case "enabled":
		return &llm.ReasoningConfig{Effort: effort, BudgetTokens: t.BudgetTokens, IncludeText: t.Display == "" || t.Display == "summarized"}
	case "adaptive":
		return &llm.ReasoningConfig{Effort: effort, IncludeText: t.Display == "summarized"}
	default: // disabled, between_tools
		return &llm.ReasoningConfig{Effort: llm.EffortNone}
	}
}

// into unmarshals one field and names it when the type is wrong.
func into(param string, raw json.RawMessage, dst any) error {
	if err := json.Unmarshal(raw, dst); err != nil {
		return apierr.Field(param, "%s is malformed", param)
	}
	return nil
}
