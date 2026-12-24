package responses

import "github.com/p-arndt/uprox/gateway/internal/llm"

func validEffort(e llm.Effort) bool {
	switch e {
	case llm.EffortNone, llm.EffortMinimal, llm.EffortLow, llm.EffortMedium,
		llm.EffortHigh, llm.EffortXHigh, llm.EffortMax:
		return true
	}
	return false
}

// budgetEfforts maps a thinking budget to the nearest reasoning level. Each
// entry holds the largest budget that still counts as its level.
var budgetEfforts = []struct {
	max    int
	effort llm.Effort
}{
	{0, llm.EffortNone},
	{1023, llm.EffortMinimal},
	{4096, llm.EffortLow},
	{16384, llm.EffortMedium},
}

func effortFor(r *llm.ReasoningConfig) llm.Effort {
	switch {
	case r == nil:
		return ""
	case r.Effort != "":
		return r.Effort
	case r.BudgetTokens == nil:
		return ""
	}
	for _, step := range budgetEfforts {
		if *r.BudgetTokens <= step.max {
			return step.effort
		}
	}
	return llm.EffortHigh
}
