package chat

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// DecodeRequest reads a /v1/chat/completions body.
func (Codec) DecodeRequest(body []byte) (*llm.Request, error) {
	o, err := parseObject(body, "")
	if err != nil {
		return nil, err
	}
	req := &llm.Request{}
	for _, step := range []func(object, *llm.Request) error{
		decodeScalars, decodeLimits, decodeUnsupported, decodeStreaming,
		decodeMessages, decodeTools, decodeToolChoice, decodeOutput,
	} {
		if err := step(o, req); err != nil {
			return nil, err
		}
	}
	o.hint(&req.Hints, "metadata", "user", "service_tier", "safety_identifier",
		"prompt_cache_key", "prompt_cache_options", "prompt_cache_retention")
	if err := o.done(); err != nil {
		return nil, err
	}
	return req, nil
}

func decodeScalars(o object, req *llm.Request) error {
	var effort string
	if err := o.decodeAll([]target{
		{"model", &req.Model},
		{"temperature", &req.Temperature},
		{"top_p", &req.TopP},
		{"seed", &req.Seed},
		{"parallel_tool_calls", &req.ParallelToolCalls},
		{"reasoning_effort", &effort},
	}); err != nil {
		return err
	}
	if req.Model == "" {
		return apierr.Field("model", "model is required")
	}
	if effort != "" {
		if !validEffort(llm.Effort(effort)) {
			return apierr.Field("reasoning_effort", "unknown reasoning_effort")
		}
		req.Reasoning = &llm.ReasoningConfig{Effort: llm.Effort(effort), IncludeText: true}
	}
	return nil
}

func decodeLimits(o object, req *llm.Request) error {
	var legacy *int
	if err := o.decodeAll([]target{{"max_completion_tokens", &req.MaxOutputTokens}, {"max_tokens", &legacy}}); err != nil {
		return err
	}
	if req.MaxOutputTokens == nil {
		req.MaxOutputTokens = legacy
	}
	raw := o.take("stop")
	if raw == nil {
		return nil
	}
	var one string
	if json.Unmarshal(raw, &one) == nil {
		req.Stop = []string{one}
		return nil
	}
	if err := json.Unmarshal(raw, &req.Stop); err != nil {
		return apierr.Field("stop", "stop must be a string or an array of strings")
	}
	return nil
}

// decodeUnsupported accepts the neutral value of fields that have no canonical
// form, because many SDK wrappers send their defaults explicitly.
func decodeUnsupported(o object, req *llm.Request) error {
	var (
		n, topLogprobs      *int
		frequency, presence *float64
		logprobs, store     *bool
		logitBias           map[string]json.RawMessage
		modalities          []string
		verbosity           string
	)
	if err := o.decodeAll([]target{
		{"n", &n}, {"top_logprobs", &topLogprobs},
		{"frequency_penalty", &frequency}, {"presence_penalty", &presence},
		{"logprobs", &logprobs}, {"store", &store},
		{"logit_bias", &logitBias}, {"modalities", &modalities},
		{"verbosity", &verbosity},
	}); err != nil {
		return err
	}
	switch {
	case n != nil && *n != 1:
		return apierr.Field("n", "only one choice can be generated")
	case logprobs != nil && *logprobs:
		return apierr.Field("logprobs", "logprobs cannot be translated")
	case topLogprobs != nil && *topLogprobs != 0:
		return apierr.Field("top_logprobs", "logprobs cannot be translated")
	case frequency != nil && *frequency != 0:
		return apierr.Field("frequency_penalty", "frequency_penalty cannot be translated")
	case presence != nil && *presence != 0:
		return apierr.Field("presence_penalty", "presence_penalty cannot be translated")
	case len(logitBias) > 0:
		return apierr.Field("logit_bias", "logit_bias cannot be translated")
	case len(modalities) > 1 || (len(modalities) == 1 && modalities[0] != "text"):
		return apierr.Field("modalities", "only text output can be translated")
	case store != nil && *store:
		return apierr.Field("store", "store only works with a provider that stores responses")
	case verbosity != "" && verbosity != "medium":
		return apierr.Field("verbosity", "verbosity cannot be translated")
	}
	if store != nil {
		req.Hints = append(req.Hints, "store")
	}
	if verbosity != "" {
		req.Hints = append(req.Hints, "verbosity")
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
	if err := so.decode("include_usage", &req.StreamUsage); err != nil {
		return err
	}
	so.hint(&req.Hints, "include_obfuscation")
	return so.done()
}
