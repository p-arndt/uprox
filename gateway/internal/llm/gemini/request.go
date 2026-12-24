package gemini

import (
	"encoding/json"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// EncodeRequest builds a generateContent body. The model and the choice between
// the streaming and the blocking method belong to the URL, not the body.
func (Codec) EncodeRequest(req *llm.Request) ([]byte, []string, error) {
	if req.ParallelToolCalls != nil && !*req.ParallelToolCalls && len(req.Tools) > 0 {
		return nil, nil, apierr.Field("parallel_tool_calls", "Gemini models cannot be limited to one tool call at a time")
	}
	system, contents, dropped, err := encodeItems(req)
	if err != nil {
		return nil, nil, err
	}
	tools, choice, err := encodeTools(req)
	if err != nil {
		return nil, nil, err
	}
	config, err := encodeConfig(req)
	if err != nil {
		return nil, nil, err
	}
	body, err := json.Marshal(generateRequest{
		SystemInstruction: system,
		Contents:          contents,
		Tools:             tools,
		ToolConfig:        choice,
		GenerationConfig:  config,
	})
	if err != nil {
		// Only the raw JSON schemas taken from the client can fail to marshal.
		return nil, nil, apierr.Wrap(apierr.InvalidRequest, err, "A tool or output schema is not valid JSON")
	}
	return body, droppedNames(req, dropped), nil
}

func droppedNames(req *llm.Request, extra []string) []string {
	names := append(slices.Clone(req.Hints), extra...)
	strict := req.Output != nil && isTrue(req.Output.Strict)
	if strict || slices.ContainsFunc(req.Tools, func(t llm.Tool) bool { return isTrue(t.Strict) }) {
		names = append(names, "strict")
	}
	slices.Sort(names)
	return slices.Compact(names)
}

func isTrue(b *bool) bool { return b != nil && *b }

func usesThinkingBudget(model string) bool {
	return strings.HasPrefix(modelName(model), "gemini-2.")
}

func modelName(model string) string {
	return strings.TrimPrefix(strings.ToLower(model), "models/")
}
