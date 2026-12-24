// Package limits combines the restrictions of organization, team, project and
// token. A lower level can only narrow what it inherits, and anything that
// cannot be determined fails closed.
package limits

import (
	"slices"
	"strings"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// Level is one step of the hierarchy with the limits it sets itself.
type Level struct {
	Scope  domain.SpendScope
	ID     domain.ID
	Name   string
	Limits domain.Limits
}

// Budget is one spend pool a request must still fit into.
type Budget struct {
	Key domain.SpendKey
	// Name is the level's name, for error messages.
	Name  string
	Limit domain.USD
}

// Effective is the combined result for one token.
type Effective struct {
	// Levels are ordered organization, team, project, token.
	Levels []Level
	// RequestsPerMinute is zero when unlimited; otherwise the strictest level wins.
	RequestsPerMinute int
	// CacheTTL comes from the nearest level that sets one; zero means off.
	CacheTTL time.Duration
}

const organizationName = "Organization"

// Resolve builds the effective limits of a token. It returns an error when the
// token's project or team is not in the snapshot, because skipping a level
// would widen what the token may do.
func Resolve(snap *domain.Snapshot, token *domain.Token) (*Effective, error) {
	if snap == nil || token == nil {
		return nil, apierr.New(apierr.Internal, "Internal gateway error")
	}
	project := snap.Projects[token.ProjectID]
	if project == nil {
		return nil, apierr.New(apierr.PermissionDenied, "The token's project is not available")
	}
	team := snap.Teams[project.TeamID]
	if team == nil {
		return nil, apierr.New(apierr.PermissionDenied, "The token's team is not available")
	}
	e := &Effective{Levels: []Level{
		{domain.ScopeOrganization, domain.OrganizationScopeID, organizationName, snap.Organization},
		{domain.ScopeTeam, team.ID, team.Name, team.Limits},
		{domain.ScopeProject, project.ID, project.Name, project.Limits},
		{domain.ScopeToken, token.ID, token.Name, token.Limits},
	}}
	if l, ok := e.rateLevel(); ok {
		e.RequestsPerMinute = *l.Limits.RequestsPerMinute
	}
	if l, ok := e.cacheLevel(); ok {
		e.CacheTTL = max(*l.Limits.CacheTTL, 0)
	}
	return e, nil
}

// rateLevel is the level with the lowest positive rate; the database rejects
// other values, so they count as unset.
func (e *Effective) rateLevel() (Level, bool) {
	var best Level
	found := false
	for _, l := range e.Levels {
		rpm := l.Limits.RequestsPerMinute
		if rpm == nil || *rpm <= 0 {
			continue
		}
		if !found || *rpm < *best.Limits.RequestsPerMinute {
			best, found = l, true
		}
	}
	return best, found
}

func (e *Effective) cacheLevel() (Level, bool) {
	for _, l := range slices.Backward(e.Levels) {
		if l.Limits.CacheTTL != nil {
			return l, true
		}
	}
	return Level{}, false
}

// AllowsConnection reports whether every level with a connection list holds id.
func (e *Effective) AllowsConnection(id domain.ID) bool {
	for _, l := range e.Levels {
		if allowed := l.Limits.AllowedConnections; allowed != nil && !slices.Contains(allowed, id) {
			return false
		}
	}
	return true
}

// AllowsModel reports whether every level with a model list matches at least one
// of the names, so a caller can pass both an alias and its target.
func (e *Effective) AllowsModel(names ...string) bool {
	for _, l := range e.Levels {
		allowed := l.Limits.AllowedModels
		if allowed == nil {
			continue
		}
		if !slices.ContainsFunc(names, func(name string) bool { return matchesAny(allowed, name) }) {
			return false
		}
	}
	return true
}

func matchesAny(patterns []string, name string) bool {
	if name == "" {
		return false
	}
	lower := strings.ToLower(name)
	return slices.ContainsFunc(patterns, func(p string) bool {
		if prefix, ok := strings.CutSuffix(p, "*"); ok {
			return strings.HasPrefix(lower, strings.ToLower(prefix))
		}
		return strings.EqualFold(p, name)
	})
}

// Budgets lists every pool with a budget, in the windows that contain now.
func (e *Effective) Budgets(now time.Time) []Budget {
	var out []Budget
	for _, l := range e.Levels {
		for _, b := range []struct {
			window domain.Window
			limit  *domain.USD
		}{
			{domain.WindowDay, l.Limits.DailyBudget},
			{domain.WindowMonth, l.Limits.MonthlyBudget},
		} {
			if b.limit == nil {
				continue
			}
			key := domain.SpendKey{Scope: l.Scope, ID: l.ID, Window: b.window, Start: b.window.Start(now)}
			out = append(out, Budget{Key: key, Name: l.Name, Limit: *b.limit})
		}
	}
	return out
}
