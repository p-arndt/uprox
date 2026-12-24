package responses

import (
	"encoding/json"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// DecodeRequest reads a /v1/responses body.
func (Codec) DecodeRequest(body []byte) (*llm.Request, error) {
	o, err := parseObject(body, "")
	if err != nil {
		return nil, err
	}
	req := &llm.Request{}
	// instructions come before input so that they lead the conversation.
	for _, step := range []func(object, *llm.Request) error{
		decodeStored, decodeScalars, decodeUnsupported, decodeInclude, decodeStreaming,
		decodeInstructions, decodeInput, decodeTools, decodeToolChoice, decodeReasoning, decodeText,
	} {
		if err := step(o, req); err != nil {
			return nil, err
		}
	}
	o.hint(&req.Hints, "metadata", "client_metadata", "user", "service_tier", "safety_identifier",
		"prompt_cache_key", "prompt_cache_options", "prompt_cache_retention")
	if err := o.done(); err != nil {
		return nil, err
	}
	if len(req.Items) == 0 {
		return nil, apierr.Field("input", "input is required")
	}
	return req, nil
}

// decodeStored rejects what only works on a provider that keeps responses.
func decodeStored(o object, req *llm.Request) error {
	for _, key := range []string{"previous_response_id", "conversation", "prompt"} {
		if o.take(key) != nil {
			return errStored(key)
		}
	}
	var background, store *bool
	if err := o.decodeAll([]target{{"background", &background}, {"store", &store}}); err != nil {
		return err
	}
	if background != nil && *background {
		return errStored("background")
	}
	if store != nil {
		if *store {
			return errStored("store")
		}
		req.Hints = append(req.Hints, "store")
	}
	return nil
}

func errStored(param string) error {
	return apierr.Field(param, "%s only works with a provider that stores responses; send the full history with store set to false", param)
}

func decodeScalars(o object, req *llm.Request) error {
	if err := o.decodeAll([]target{
		{"model", &req.Model},
		{"max_output_tokens", &req.MaxOutputTokens},
		{"temperature", &req.Temperature},
		{"top_p", &req.TopP},
		{"parallel_tool_calls", &req.ParallelToolCalls},
	}); err != nil {
		return err
	}
	if req.Model == "" {
		return apierr.Field("model", "model is required")
	}
	return nil
}

// decodeUnsupported accepts the neutral value of fields that have no canonical
// form, because many SDK wrappers send their defaults explicitly.
func decodeUnsupported(o object, req *llm.Request) error {
	var (
		topLogprobs         *int
		frequency, presence *float64
		truncation          string
	)
	if err := o.decodeAll([]target{
		{"top_logprobs", &topLogprobs}, {"truncation", &truncation},
		{"frequency_penalty", &frequency}, {"presence_penalty", &presence},
	}); err != nil {
		return err
	}
	switch {
	case topLogprobs != nil && *topLogprobs != 0:
		return apierr.Field("top_logprobs", "logprobs cannot be translated")
	case frequency != nil && *frequency != 0:
		return apierr.Field("frequency_penalty", "frequency_penalty cannot be translated")
	case presence != nil && *presence != 0:
		return apierr.Field("presence_penalty", "presence_penalty cannot be translated")
	case truncation != "" && truncation != "disabled":
		return apierr.Field("truncation", "automatic truncation cannot be translated")
	}
	if truncation != "" {
		req.Hints = append(req.Hints, "truncation")
	}
	return nil
}

// harmlessIncludes only add data to items that translation never produces, or
// that the answer carries anyway.
var harmlessIncludes = []string{
	encryptedContent, "message.input_image.image_url", "file_search_call.results",
	"web_search_call.results", "web_search_call.action.sources",
	"computer_call_output.output.image_url", "code_interpreter_call.outputs",
}

func decodeInclude(o object, req *llm.Request) error {
	var include []string
	if err := o.decode("include", &include); err != nil {
		return err
	}
	for _, v := range include {
		if !slices.Contains(harmlessIncludes, v) {
			return apierr.Field("include", "an included field cannot be translated")
		}
	}
	if len(include) > 0 {
		req.Hints = append(req.Hints, "include")
	}
	return nil
}

func decodeStreaming(o object, req *llm.Request) error {
	if err := o.decode("stream", &req.Stream); err != nil {
		return err
	}
	raw := o.take("stream_options")
	if raw == nil {
		return nil
	}
	so, err := parseObject(raw, "stream_options")
	if err != nil {
		return err
	}
	so.hint(&req.Hints, "include_obfuscation")
	return so.done()
}

func decodeReasoning(o object, req *llm.Request) error {
	raw := o.take("reasoning")
	if raw == nil {
		return nil
	}
	r, err := parseObject(raw, "reasoning")
	if err != nil {
		return err
	}
	var effort, summary, legacy, context, mode string
	if err := r.decodeAll([]target{
		{"effort", &effort}, {"summary", &summary}, {"generate_summary", &legacy},
		{"context", &context}, {"mode", &mode},
	}); err != nil {
		return err
	}
	switch {
	case effort != "" && !validEffort(llm.Effort(effort)):
		return apierr.Field("reasoning.effort", "unknown reasoning effort")
	case context != "" && context != "auto":
		return apierr.Field("reasoning.context", "reasoning.context cannot be translated")
	case mode != "" && mode != "standard":
		return apierr.Field("reasoning.mode", "reasoning.mode cannot be translated")
	}
	includeText := summary != "" || legacy != ""
	if effort != "" || includeText {
		req.Reasoning = &llm.ReasoningConfig{Effort: llm.Effort(effort), IncludeText: includeText}
	}
	return r.done()
}

func decodeText(o object, req *llm.Request) error {
	raw := o.take("text")
	if raw == nil {
		return nil
	}
	t, err := parseObject(raw, "text")
	if err != nil {
		return err
	}
	var verbosity string
	if err := t.decode("verbosity", &verbosity); err != nil {
		return err
	}
	// A style preference that Codex sends with every request.
	if verbosity != "" {
		req.Hints = append(req.Hints, "verbosity")
	}
	if format := t.take("format"); format != nil {
		if err := decodeFormat(format, req); err != nil {
			return err
		}
	}
	return t.done()
}

func decodeFormat(raw json.RawMessage, req *llm.Request) error {
	f, err := parseObject(raw, "text.format")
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
		out := &llm.OutputFormat{Schema: f.take("schema")}
		if err := f.decodeAll([]target{{"name", &out.Name}, {"strict", &out.Strict}}); err != nil {
			return err
		}
		if out.Schema == nil {
			return apierr.Field("text.format.schema", "schema is required")
		}
		if f.take("description") != nil {
			req.Hints = append(req.Hints, "text.format.description")
		}
		req.Output = out
	default:
		return apierr.Field("text.format.type", "unknown text format")
	}
	return f.done()
}
