package responses

import (
	"slices"
	"strconv"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Reasoning levels differ per OpenAI model, and a level a model lacks is an
// HTTP 400. Source, read 2026-12-23: the model pages under
// https://developers.openai.com/api/docs/models/<model> and
// https://developers.openai.com/api/docs/guides/reasoning#reasoning-effort.

// effortOrder ranks the levels for clamping.
var effortOrder = []llm.Effort{
	llm.EffortNone, llm.EffortMinimal, llm.EffortLow, llm.EffortMedium,
	llm.EffortHigh, llm.EffortXHigh, llm.EffortMax,
}

type modelEfforts struct {
	models  []string
	efforts []llm.Effort
}

func levels(from, to llm.Effort) []llm.Effort {
	return effortOrder[slices.Index(effortOrder, from) : slices.Index(effortOrder, to)+1]
}

func withNone(from, to llm.Effort) []llm.Effort {
	return append([]llm.Effort{llm.EffortNone}, levels(from, to)...)
}

var effortTable = []modelEfforts{
	{[]string{"gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-sol", "gpt-6-astra"}, levels(llm.EffortLow, llm.EffortMax)},
	{[]string{"gpt-6.1-terra", "gpt-6-sol", "gpt-6-luna", "gpt-5.6", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna"}, withNone(llm.EffortLow, llm.EffortMax)},
	{[]string{"gpt-5.5", "gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano", "gpt-5.2"}, withNone(llm.EffortLow, llm.EffortXHigh)},
	{[]string{"gpt-5.5-pro", "gpt-5.4-pro", "gpt-5.2-pro"}, levels(llm.EffortMedium, llm.EffortXHigh)},
	{[]string{"gpt-5-pro"}, levels(llm.EffortHigh, llm.EffortHigh)},
	{[]string{"gpt-5.3-codex", "gpt-5.2-codex"}, levels(llm.EffortLow, llm.EffortXHigh)},
	{[]string{"gpt-5.1"}, withNone(llm.EffortLow, llm.EffortHigh)},
	// The pages of the mini, nano and o-series models list no levels; these are
	// the ones their generation introduced.
	{[]string{"gpt-5", "gpt-5-mini", "gpt-5-nano"}, levels(llm.EffortMinimal, llm.EffortHigh)},
	{[]string{"o1", "o3", "o3-mini", "o3-pro", "o4-mini"}, levels(llm.EffortLow, llm.EffortHigh)},
	// Not reasoning models.
	{[]string{"gpt-4o", "gpt-4o-mini", "gpt-4.1", "gpt-4.1-mini", "gpt-4.1-nano"}, nil},
}

// unknownEfforts serves models the table does not list, such as deployments
// with their own names. It leaves out the two levels that newer and older
// models disagree on.
var unknownEfforts = levels(llm.EffortLow, llm.EffortMax)

// baseModel strips a snapshot date such as "-2026-03-05".
func baseModel(model string) string {
	const suffix = len("-2006-01-02")
	if n := len(model) - suffix; n > 0 && strings.HasPrefix(model[n:], "-20") && strings.Count(model[n:], "-") == 3 {
		return model[:n]
	}
	return model
}

func effortsOf(model string) []llm.Effort {
	model = baseModel(model)
	for _, row := range effortTable {
		if slices.Contains(row.models, model) {
			return row.efforts
		}
	}
	return unknownEfforts
}

// ChatRefusesTools reports whether OpenAI refuses function tools for the model in
// Chat Completions at this reasoning level, "" being the model's default. From
// GPT-5.4 on, Chat takes tools only while the model does not reason. Measured
// against the API on 2026-12-24; newer versions are assumed to behave the same.
func ChatRefusesTools(model string, effort llm.Effort) bool {
	version, ok := gptVersion(model)
	if !ok || slices.Compare(version, []int{5, 4}) < 0 {
		return false
	}
	switch effort {
	case "":
		// Up to GPT-5.5 the default is not to reason.
		return slices.Compare(version, []int{5, 6}) >= 0
	case llm.EffortNone:
		return listed(model) && !slices.Contains(effortsOf(model), llm.EffortNone)
	case llm.EffortMinimal, llm.EffortLow, llm.EffortMedium, llm.EffortHigh, llm.EffortXHigh, llm.EffortMax:
	}
	return true
}

// gptVersion reads the major and minor version of a name such as "gpt-6.2-sol".
func gptVersion(model string) ([]int, bool) {
	rest, ok := strings.CutPrefix(model, "gpt-")
	if !ok {
		return nil, false
	}
	number, _, _ := strings.Cut(rest, "-")
	first, second, hasMinor := strings.Cut(number, ".")
	major, err := strconv.Atoi(first)
	if err != nil {
		return nil, false
	}
	minor := 0
	if hasMinor {
		if minor, err = strconv.Atoi(second); err != nil {
			return nil, false
		}
	}
	return []int{major, minor}, true
}

// clampEffort returns the nearest level the model supports, the lower one on a
// tie, or "" when none fits. A request to reason is never turned into "none".
func clampEffort(model string, want llm.Effort) llm.Effort {
	supported := effortsOf(model)
	if slices.Contains(supported, want) {
		return want
	}
	// Turning thinking off has a substitute only where the model is known to
	// reason: its lowest level.
	if want == llm.EffortNone && !listed(model) {
		return ""
	}
	rank := slices.Index(effortOrder, want)
	best, distance := llm.Effort(""), len(effortOrder)
	for _, e := range supported {
		if d := abs(slices.Index(effortOrder, e) - rank); e != llm.EffortNone && d < distance {
			best, distance = e, d
		}
	}
	return best
}

func listed(model string) bool {
	model = baseModel(model)
	return slices.ContainsFunc(effortTable, func(row modelEfforts) bool { return slices.Contains(row.models, model) })
}

func abs(n int) int { return max(n, -n) }

// fitReasoning adjusts the reasoning settings to the model and reports whether
// a requested level had to be left out altogether.
func fitReasoning(model string, r *wireReasoning) (*wireReasoning, bool) {
	if r == nil {
		return nil, false
	}
	out, lost := *r, false
	if out.Effort != "" {
		out.Effort = string(clampEffort(model, llm.Effort(out.Effort)))
		lost = out.Effort == ""
	}
	// A model without any reasoning level rejects the whole object.
	if len(effortsOf(model)) == 0 {
		out = wireReasoning{}
	}
	if out == (wireReasoning{}) {
		return nil, lost
	}
	return &out, lost
}
