package postgres

import (
	"context"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestWaitForSchema(t *testing.T) {
	t.Parallel()
	empty := emptyDB(t)
	err := WaitForSchema(context.Background(), empty, 500*time.Millisecond, nil)
	if err == nil || !strings.Contains(err.Error(), "missing tables") {
		t.Fatalf("want a missing tables error, got %v", err)
	}
	if err := WaitForSchema(context.Background(), migratedDB(t), 5*time.Second, nil); err != nil {
		t.Fatal(err)
	}
}

func TestSnapshot(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	exec(t, pool, `insert into settings (id, daily_budget_usd, cache_ttl_seconds) values (1, 12.5, 0)`)
	exec(t, pool, `update token set allowed_models = '{}', allowed_connections = array[$1::uuid],
		endpoints = '{generate}', requests_per_minute = 7`, teamID)
	exec(t, pool, `insert into token (project_id, name, display, hashed_token, revoked_at)
		values ($1, 'old', 'x', 'hash-revoked', now())`, projectID)
	exec(t, pool, `insert into project (id, team_id, name, slug, deleted_at)
		values ('00000000-0000-0000-0000-000000000009', $1, 'Gone', 'gone', now())`, teamID)
	exec(t, pool, `insert into team (id, name, slug, deleted_at)
		values ('00000000-0000-0000-0000-000000000008', 'Gone', 'gone', now())`)
	exec(t, pool, `insert into project (id, team_id, name, slug)
		values ('00000000-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000008', 'Orphan', 'o')`)
	exec(t, pool, `insert into token (project_id, name, display, hashed_token) values
		('00000000-0000-0000-0000-000000000009', 'a', 'x', 'hash-deleted-project'),
		('00000000-0000-0000-0000-000000000007', 'b', 'x', 'hash-deleted-team')`)
	exec(t, pool, `insert into provider_connection (slug, provider, label, priority, encrypted_key)
		values ('low', 'openai', 'l', 0, 'k'), ('high', 'anthropic', 'h', 5, 'k')`)
	exec(t, pool, `insert into model_alias (name, targets) values ('smart', '{low/a,b}')`)
	exec(t, pool, `insert into model_price (is_default, model, input_per_mtok, output_per_mtok, max_output_tokens)
		values (true, 'GPT-x', 1, 2, 100), (false, 'gpt-x', 3, 4, null)`)

	store := NewConfigStore(pool, ConfigStoreOptions{})
	if store.Snapshot() == nil || store.Age() != math.MaxInt64 {
		t.Fatal("an unloaded store must hold an empty, stale snapshot")
	}
	if err := store.Load(context.Background()); err != nil {
		t.Fatal(err)
	}
	snap := store.Snapshot()
	if len(snap.Teams) != 1 || len(snap.Projects) != 1 || len(snap.TokensByHash) != 1 {
		t.Fatalf("teams=%d projects=%d tokens=%d", len(snap.Teams), len(snap.Projects), len(snap.TokensByHash))
	}
	org := snap.Organization
	if org.DailyBudget == nil || *org.DailyBudget != domain.USDFromFloat(12.5) || org.MonthlyBudget != nil ||
		org.CacheTTL == nil || *org.CacheTTL != 0 || org.AllowedModels != nil {
		t.Errorf("organization limits: %+v", org)
	}
	tok := snap.TokensByHash["hash-ci"]
	if tok.Limits.AllowedModels == nil || len(tok.Limits.AllowedModels) != 0 {
		t.Errorf("empty allowlist must stay empty and non-nil: %#v", tok.Limits.AllowedModels)
	}
	if len(tok.Limits.AllowedConnections) != 1 || tok.Limits.AllowedConnections[0] != teamID ||
		*tok.Limits.RequestsPerMinute != 7 || len(tok.Endpoints) != 1 || tok.ProjectID != projectID {
		t.Errorf("token: %+v", tok)
	}
	if p := snap.Projects[projectID]; p.TeamID != teamID || p.Limits.AllowedConnections != nil {
		t.Errorf("project: %+v", p)
	}
	if len(snap.Connections) != 2 || snap.Connections[0].Slug != "high" {
		t.Errorf("connections are not ordered by priority: %v", snap.Connections)
	}
	if a := snap.Aliases["smart"]; len(a.Targets) != 2 {
		t.Errorf("alias: %+v", a)
	}
	if p := snap.Prices["gpt-x"]; len(snap.Prices) != 1 || p.Input != 3 || p.CacheRead != nil {
		t.Errorf("custom price must win: %+v", snap.Prices)
	}

	exec(t, pool, "alter table model_alias rename to model_alias_gone")
	if err := store.Load(context.Background()); err == nil {
		t.Fatal("want a load error")
	}
	if store.Snapshot() != snap {
		t.Error("a failed reload must keep the last snapshot")
	}
}

func TestConfigStoreReloadsOnNotify(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	// The periodic reload is far off, so only notifications can explain a change.
	store := NewConfigStore(pool, ConfigStoreOptions{ReloadEvery: time.Hour, Debounce: 20 * time.Millisecond})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error)
	go func() { done <- store.Run(ctx) }()
	defer func() {
		cancel()
		if err := <-done; err != nil {
			t.Error(err)
		}
	}()
	tokens := func(n int) func() bool {
		return func() bool { return len(store.Snapshot().TokensByHash) == n }
	}
	eventually(t, "the first load", tokens(1))
	exec(t, pool, "update token set revoked_at = now()")
	eventually(t, "the revocation", tokens(0))

	const listener = `from pg_stat_activity where datname = current_database() and query = 'listen uprox_config'`
	old := query[int](t, pool, "select pid "+listener)
	exec(t, pool, "select pg_terminate_backend($1)", old)
	exec(t, pool, "update token set revoked_at = null")
	eventually(t, "the reload after a reconnect", tokens(1))
	eventually(t, "a new listener", func() bool {
		return query[int](t, pool, "select count(*) "+listener+" and pid <> $1", old) == 1
	})
	exec(t, pool, "update token set revoked_at = now()")
	eventually(t, "a notification on the new connection", tokens(0))
}
