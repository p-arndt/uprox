package gemini

import (
	"encoding/json"
	"math"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// maxStopSequences is the limit of generationConfig.stopSequences.
const maxStopSequences = 5

func encodeConfig(req *llm.Request) (*generationConfig, error) {
	if len(req.Stop) > maxStopSequences {
		return nil, apierr.Field("stop", "Gemini accepts at most %d stop sequences", maxStopSequences)
	}
	if req.Seed != nil && (*req.Seed < math.MinInt32 || *req.Seed > math.MaxInt32) {
		return nil, apierr.Field("seed", "Gemini seeds must fit in 32 bits")
	}
	cfg := generationConfig{
		Temperature:     req.Temperature,
		TopP:            req.TopP,
		MaxOutputTokens: req.MaxOutputTokens,
		StopSequences:   req.Stop,
		Seed:            req.Seed,
		ThinkingConfig:  encodeThinking(req.Model, req.Reasoning),
	}
	if req.Output != nil {
		cfg.ResponseMimeType = "application/json"
		if len(req.Output.Schema) > 0 {
			if !json.Valid(req.Output.Schema) {
				return nil, apierr.Field("response_format", "The output schema is not valid JSON")
			}
			cfg.ResponseJSONSchema = req.Output.Schema
		}
	}
	if cfg.ResponseMimeType == "" && len(cfg.StopSequences) == 0 && cfg.ThinkingConfig == nil &&
		cfg.Temperature == nil && cfg.TopP == nil && cfg.MaxOutputTokens == nil && cfg.Seed == nil {
		return nil, nil
	}
	return &cfg, nil
}

// encodeThinking sends a token budget to Gemini 2.5 and a level to everything
// newer, converting whichever of the two the client chose.
func encodeThinking(model string, r *llm.ReasoningConfig) *thinkingConfig {
	if r == nil {
		return nil
	}
	cfg := &thinkingConfig{IncludeThoughts: r.IncludeText}
	if usesThinkingBudget(model) {
		cfg.ThinkingBudget = thinkingBudget(model, r)
	} else {
		cfg.ThinkingLevel = thinkingLevel(model, r)
	}
	if !cfg.IncludeThoughts && cfg.ThinkingBudget == nil && cfg.ThinkingLevel == "" {
		return nil
	}
	return cfg
}

type budgetRange struct {
	prefix   string
	min, max int
}

// budgetRanges follows the table at
// https://ai.google.dev/gemini-api/docs/generate-content/thinking#set-budget;
// the first matching prefix wins.
var budgetRanges = []budgetRange{
	{"gemini-2.5-pro", 128, 32768},
	{"gemini-2.5-flash-lite", 0, 24576},
	{"gemini-2.", 0, 24576},
}

var effortBudgets = map[llm.Effort]int{
	llm.EffortNone:    0,
	llm.EffortMinimal: 512,
	llm.EffortLow:     1024,
	llm.EffortMedium:  8192,
	llm.EffortHigh:    24576,
	llm.EffortXHigh:   32768,
	llm.EffortMax:     32768,
}

func thinkingBudget(model string, r *llm.ReasoningConfig) *int {
	if r.BudgetTokens != nil {
		return r.BudgetTokens
	}
	budget, ok := effortBudgets[r.Effort]
	if !ok {
		return nil
	}
	i := slices.IndexFunc(budgetRanges, func(br budgetRange) bool {
		return strings.HasPrefix(modelName(model), br.prefix)
	})
	if i >= 0 {
		budget = min(max(budget, budgetRanges[i].min), budgetRanges[i].max)
	}
	return &budget
}

var levelOrder = []string{"minimal", "low", "medium", "high", "xhigh"}

type levelSupport struct {
	prefix    string
	supported []string
}

// modelLevels follows the table at
// https://ai.google.dev/gemini-api/docs/generate-content/thinking#thinking-levels;
// the first matching prefix wins.
var modelLevels = []levelSupport{
	{"gemini-helium", levelOrder},
	{"gemini-4-neon", levelOrder[1:]},
	{"gemini-4-hydrogen", levelOrder[1:]},
	{"gemini-3-pro", []string{"low", "high"}},
	{"gemini-3.6-flash", levelOrder[:4]},
	{"gemini-3.5-flash-lite", levelOrder[:4]},
	{"gemini-3.1-flash-lite", levelOrder[:4]},
	{"gemini-3-flash", levelOrder[:4]},
}

// commonLevels is what every listed text model accepts, so it is the safe
// choice for a model the table does not know.
var commonLevels = []string{"low", "medium", "high"}

// thinkingLevel returns the supported level closest to the wanted one, or ""
// to keep the model's default.
func thinkingLevel(model string, r *llm.ReasoningConfig) string {
	effort := r.Effort
	if effort == "" && r.BudgetTokens != nil {
		effort = budgetEffort(*r.BudgetTokens)
	}
	rank := slices.Index(levelOrder, levelName(effort))
	if rank < 0 {
		return ""
	}
	supported := commonLevels
	for _, m := range modelLevels {
		if strings.HasPrefix(modelName(model), m.prefix) {
			supported = m.supported
			break
		}
	}
	best := supported[0]
	for _, level := range supported {
		if slices.Index(levelOrder, level) <= rank {
			best = level
		}
	}
	return best
}

// levelName folds the efforts Gemini has no name for onto its nearest level.
func levelName(effort llm.Effort) string {
	switch effort {
	case llm.EffortNone:
		return "minimal"
	case llm.EffortMax:
		return "xhigh"
	case llm.EffortMinimal, llm.EffortLow, llm.EffortMedium, llm.EffortHigh, llm.EffortXHigh:
		return string(effort)
	default:
		return ""
	}
}

// budgetEffort returns "" for a negative budget, which asks for dynamic thinking.
func budgetEffort(budget int) llm.Effort {
	switch {
	case budget < 0:
		return ""
	case budget == 0:
		return llm.EffortNone
	case budget <= 512:
		return llm.EffortMinimal
	case budget <= 1024:
		return llm.EffortLow
	case budget <= 8192:
		return llm.EffortMedium
	case budget <= 24576:
		return llm.EffortHigh
	default:
		return llm.EffortXHigh
	}
}
