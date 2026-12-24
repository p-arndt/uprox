package messages

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// The table follows these pages of platform.claude.com/docs/en (December 2026):
// build-with-claude/thinking/reference/configuration (thinking types, sampling
// parameters), build-with-claude/effort (levels) and
// agents-and-tools/tool-use/define-tools (forced tool use).

// offMode says how a model is told not to think up front.
type offMode int

const (
	offByDefault  offMode = iota // leaving thinking out is enough
	offDisabled                  // thinks by default, accepts "disabled"
	offBetween                   // accepts only "between_tools"
	offImpossible                // always thinks
)

// effortSupport is the set of output_config.effort levels a model takes.
type effortSupport int

const (
	effortAll      effortSupport = iota // low to max
	effortNoXHigh                       // low, medium, high, max
	effortUpToHigh                      // low, medium, high
	effortAbsent                        // the field is rejected
)

type capabilities struct {
	// adaptive models take thinking.type "adaptive", budgeted ones "enabled"
	// with budget_tokens. Some take both.
	adaptive, budgeted bool
	off                offMode
	effort             effortSupport
	// freeSampling allows temperature and top_p other than the defaults while
	// thinking is off.
	freeSampling bool
	noForcedTool bool
}

var (
	newest      = capabilities{adaptive: true, off: offImpossible, noForcedTool: true}
	alwaysOn    = capabilities{adaptive: true, off: offImpossible}
	defaultOn   = capabilities{adaptive: true, off: offDisabled}
	adaptiveOpt = capabilities{adaptive: true, off: offByDefault}
	bothStyles  = capabilities{adaptive: true, budgeted: true, effort: effortNoXHigh, freeSampling: true}
	budgetOnly  = capabilities{budgeted: true, effort: effortAbsent, freeSampling: true}
)

var modelTable = map[string]capabilities{
	"claude-fable-5-2":      newest,
	"claude-mythos-5-2":     newest,
	"claude-fable-5-1":      newest,
	"claude-mythos-5-1":     newest,
	"claude-opus-5-6":       newest,
	"claude-sonnet-5-6":     newest,
	"claude-opus-5-5":       newest,
	"claude-sonnet-5-5":     {adaptive: true, off: offBetween, noForcedTool: true},
	"claude-fable-5":        alwaysOn,
	"claude-mythos-5":       alwaysOn,
	"claude-mythos-preview": {adaptive: true, budgeted: true, off: offImpossible, effort: effortNoXHigh},
	"claude-opus-5":         defaultOn,
	"claude-sonnet-5":       defaultOn,
	"claude-haiku-5-5":      defaultOn,
	"claude-opus-4-8":       adaptiveOpt,
	"claude-opus-4-7":       adaptiveOpt,
	"claude-opus-4-6":       bothStyles,
	"claude-sonnet-4-6":     bothStyles,
	"claude-opus-4-5":       {budgeted: true, effort: effortUpToHigh, freeSampling: true},
	"claude-sonnet-4-5":     budgetOnly,
	"claude-haiku-4-5":      budgetOnly,
	"claude-opus-4-1":       budgetOnly,
	"claude-opus-4":         budgetOnly,
	"claude-sonnet-4":       budgetOnly,
	"claude-3":              budgetOnly,
}

// capabilitiesOf finds a model by its name, with or without a platform prefix,
// date or version suffix. Unknown models are assumed to behave like the newest.
func capabilitiesOf(model string) capabilities {
	name := strings.ToLower(model)
	if i := strings.Index(name, "claude-"); i > 0 {
		name = name[i:]
	}
	best, found := "", newest
	for prefix, c := range modelTable {
		if len(prefix) > len(best) && matchesModel(name, prefix) {
			best, found = prefix, c
		}
	}
	return found
}

// matchesModel keeps "claude-opus-5" from claiming a later "claude-opus-5-7":
// only a date or platform suffix may follow. The 3.x names carry the variant
// after the version.
func matchesModel(name, prefix string) bool {
	rest, ok := strings.CutPrefix(name, prefix)
	switch {
	case !ok:
		return false
	case rest == "" || prefix == "claude-3" || rest[0] == '@' || rest[0] == ':':
		return true
	case rest[0] != '-':
		return false
	}
	suffix := rest[1:]
	return suffix == "latest" || (len(suffix) >= 8 && strings.Trim(suffix[:8], "0123456789") == "")
}

// clamp fits a canonical effort into what the model accepts.
func (s effortSupport) clamp(e llm.Effort) llm.Effort {
	switch {
	case s == effortAbsent || e == "":
		return ""
	case e == llm.EffortNone || e == llm.EffortMinimal:
		return llm.EffortLow
	case e == llm.EffortXHigh && s != effortAll:
		return llm.EffortHigh
	case e == llm.EffortMax && s == effortUpToHigh:
		return llm.EffortHigh
	default:
		return e
	}
}

// minBudget is the smallest budget_tokens the API accepts.
const minBudget = 1024

// budgetFor turns a level into a token budget for models without adaptive
// thinking.
func budgetFor(e llm.Effort) int {
	switch e {
	case llm.EffortMinimal:
		return minBudget
	case llm.EffortLow:
		return 4_000
	case llm.EffortHigh:
		return 16_000
	case llm.EffortXHigh:
		return 32_000
	case llm.EffortMax:
		return 48_000
	default:
		return 10_000
	}
}

// effortFor turns a token budget into a level for models without budgets.
func effortFor(budget int) llm.Effort {
	switch {
	case budget <= 4_096:
		return llm.EffortLow
	case budget <= 12_000:
		return llm.EffortMedium
	case budget <= 24_000:
		return llm.EffortHigh
	default:
		return llm.EffortXHigh
	}
}
