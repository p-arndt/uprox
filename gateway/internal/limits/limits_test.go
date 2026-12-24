package limits_test

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
)

func snapshot(org, team, project, token domain.Limits) (*domain.Snapshot, *domain.Token) {
	snap := &domain.Snapshot{
		Organization: org,
		Teams:        map[domain.ID]*domain.Team{"t": {ID: "t", Name: "Team A", Limits: team}},
		Projects:     map[domain.ID]*domain.Project{"p": {ID: "p", TeamID: "t", Name: "Proj", Limits: project}},
	}
	return snap, &domain.Token{ID: "k", ProjectID: "p", Name: "ci", Limits: token}
}

func resolve(t *testing.T, org, team, project, token domain.Limits) *limits.Effective {
	t.Helper()
	e, err := limits.Resolve(snapshot(org, team, project, token))
	if err != nil {
		t.Fatal(err)
	}
	return e
}

func TestResolveFailsClosed(t *testing.T) {
	t.Parallel()
	snap, token := snapshot(domain.Limits{}, domain.Limits{}, domain.Limits{}, domain.Limits{})
	delete(snap.Teams, "t")
	if _, err := limits.Resolve(snap, token); err == nil {
		t.Error("missing team accepted")
	}
	delete(snap.Projects, "p")
	if _, err := limits.Resolve(snap, token); err == nil {
		t.Error("missing project accepted")
	}
}

func TestAllowLists(t *testing.T) {
	t.Parallel()
	models := func(m ...string) domain.Limits { return domain.Limits{AllowedModels: append([]string{}, m...)} }
	tests := []struct {
		name      string
		org, tok  domain.Limits
		ask       []string
		wantModel bool
	}{
		{"no opinion", domain.Limits{}, domain.Limits{}, []string{"gpt-6"}, true},
		{"empty allows nothing", domain.Limits{}, models(), []string{"gpt-6"}, false},
		{"case-insensitive", models("GPT-6"), domain.Limits{}, []string{"gpt-6"}, true},
		{"prefix", models("claude-*"), domain.Limits{}, []string{"Claude-Opus"}, true},
		{"exact is not prefix", models("gpt-6"), domain.Limits{}, []string{"gpt-6-mini"}, false},
		{"lower level cannot widen", models("gpt-*"), models("claude-x"), []string{"claude-x"}, false},
		{"any name per level", models("smart"), models("gpt-6"), []string{"smart", "gpt-6"}, true},
		{"no names", models("*"), domain.Limits{}, nil, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			e := resolve(t, tt.org, domain.Limits{}, domain.Limits{}, tt.tok)
			if got := e.AllowsModel(tt.ask...); got != tt.wantModel {
				t.Errorf("AllowsModel(%v) = %v", tt.ask, got)
			}
		})
	}
}

func TestAllowsConnection(t *testing.T) {
	t.Parallel()
	list := func(ids ...domain.ID) domain.Limits {
		return domain.Limits{AllowedConnections: append([]domain.ID{}, ids...)}
	}
	e := resolve(t, list("a", "b"), domain.Limits{}, list("b", "c"), domain.Limits{})
	for id, want := range map[domain.ID]bool{"a": false, "b": true, "c": false} {
		if got := e.AllowsConnection(id); got != want {
			t.Errorf("AllowsConnection(%s) = %v", id, got)
		}
	}
	if resolve(t, list(), domain.Limits{}, domain.Limits{}, domain.Limits{}).AllowsConnection("a") {
		t.Error("empty list allowed a connection")
	}
}

func TestRateCacheBudgetsAndExplain(t *testing.T) {
	t.Parallel()
	e := resolve(t,
		domain.Limits{RequestsPerMinute: new(100), CacheTTL: new(time.Hour), MonthlyBudget: new(10 * domain.Dollar)},
		domain.Limits{RequestsPerMinute: new(5)},
		domain.Limits{CacheTTL: new(time.Duration(0))},
		domain.Limits{RequestsPerMinute: new(50), DailyBudget: new(domain.Dollar)},
	)
	if e.RequestsPerMinute != 5 || e.CacheTTL != 0 {
		t.Errorf("rpm=%d ttl=%v", e.RequestsPerMinute, e.CacheTTL)
	}
	now := time.Date(2026, 3, 15, 13, 0, 0, 0, time.UTC)
	budgets := e.Budgets(now)
	if len(budgets) != 2 || budgets[0].Key.Scope != domain.ScopeOrganization ||
		budgets[0].Key.Start != domain.WindowMonth.Start(now) ||
		budgets[1].Key.ID != "k" || budgets[1].Name != "ci" || budgets[1].Key.Start != domain.WindowDay.Start(now) {
		t.Errorf("budgets = %+v", budgets)
	}
	ex := e.Explain()
	if ex.RequestsPerMinute.Source.Scope != domain.ScopeTeam || ex.Cache.Source.Scope != domain.ScopeProject {
		t.Errorf("sources = %+v %+v", ex.RequestsPerMinute, ex.Cache)
	}
	raw, err := json.Marshal(ex)
	if err != nil || !strings.Contains(string(raw), `"modelRestrictions":[]`) {
		t.Errorf("json = %s, %v", raw, err)
	}
}
