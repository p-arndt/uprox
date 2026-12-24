package limits

import (
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// Source names the level a value comes from.
type Source struct {
	Scope domain.SpendScope `json:"scope"`
	ID    domain.ID         `json:"id"`
	Name  string            `json:"name"`
}

// RateExplanation is the winning rate limit.
type RateExplanation struct {
	Value  int    `json:"value"`
	Source Source `json:"source"`
}

// CacheExplanation is the winning cache lifetime; zero seconds means off.
type CacheExplanation struct {
	Seconds int64  `json:"seconds"`
	Source  Source `json:"source"`
}

// BudgetExplanation is one budget pool.
type BudgetExplanation struct {
	Window   domain.Window `json:"window"`
	LimitUSD float64       `json:"limitUsd"`
	Source   Source        `json:"source"`
}

// ConnectionRestriction is one level's connection list. All restrictions apply
// together, and an empty list allows nothing.
type ConnectionRestriction struct {
	ConnectionIDs []domain.ID `json:"connectionIds"`
	Source        Source      `json:"source"`
}

// ModelRestriction is one level's model list. All restrictions apply together,
// and an empty list allows nothing.
type ModelRestriction struct {
	Models []string `json:"models"`
	Source Source   `json:"source"`
}

// Explanation shows every effective value with its origin, for the console.
// A null rate or cache entry means no level sets one.
type Explanation struct {
	RequestsPerMinute      *RateExplanation        `json:"requestsPerMinute"`
	Cache                  *CacheExplanation       `json:"cache"`
	Budgets                []BudgetExplanation     `json:"budgets"`
	ConnectionRestrictions []ConnectionRestriction `json:"connectionRestrictions"`
	ModelRestrictions      []ModelRestriction      `json:"modelRestrictions"`
}

func source(l Level) Source { return Source{Scope: l.Scope, ID: l.ID, Name: l.Name} }

// Explain describes the effective limits and where each comes from.
func (e *Effective) Explain() Explanation {
	// non-nil slices, so the console reads [] rather than null
	out := Explanation{
		Budgets:                []BudgetExplanation{},
		ConnectionRestrictions: []ConnectionRestriction{},
		ModelRestrictions:      []ModelRestriction{},
	}
	if l, ok := e.rateLevel(); ok {
		out.RequestsPerMinute = &RateExplanation{Value: e.RequestsPerMinute, Source: source(l)}
	}
	if l, ok := e.cacheLevel(); ok {
		out.Cache = &CacheExplanation{Seconds: int64(e.CacheTTL.Seconds()), Source: source(l)}
	}
	for _, l := range e.Levels {
		out.addBudget(l, domain.WindowDay, l.Limits.DailyBudget)
		out.addBudget(l, domain.WindowMonth, l.Limits.MonthlyBudget)
		if ids := l.Limits.AllowedConnections; ids != nil {
			out.ConnectionRestrictions = append(out.ConnectionRestrictions,
				ConnectionRestriction{ConnectionIDs: append([]domain.ID{}, ids...), Source: source(l)})
		}
		if models := l.Limits.AllowedModels; models != nil {
			out.ModelRestrictions = append(out.ModelRestrictions,
				ModelRestriction{Models: slices.Concat([]string{}, models), Source: source(l)})
		}
	}
	return out
}

func (x *Explanation) addBudget(l Level, w domain.Window, limit *domain.USD) {
	if limit != nil {
		x.Budgets = append(x.Budgets, BudgetExplanation{Window: w, LimitUSD: limit.Float64(), Source: source(l)})
	}
}
