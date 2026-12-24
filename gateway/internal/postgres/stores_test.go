package postgres

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestRateLimiter(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	l := NewRateLimiter(pool, nil)
	ctx := context.Background()
	// Stay clear of a window boundary, which would reset the count mid-test.
	if s := time.Now().Second(); s > 57 {
		time.Sleep(time.Duration(61-s) * time.Second)
	}
	for i, want := range []bool{true, true, false, false} {
		d, err := l.Allow(ctx, tokenID, 2)
		if err != nil {
			t.Fatal(err)
		}
		if d.Allowed != want || (!want && (d.RetryAfter < time.Second || d.RetryAfter > time.Minute)) {
			t.Fatalf("call %d: %+v", i, d)
		}
	}
	if n := query[int](t, pool, "select count from rate_limit_window"); n != 2 {
		t.Errorf("refused requests must not count: %d", n)
	}
	exec(t, pool, "update rate_limit_window set window_start = window_start - interval '5 minutes'")
	if err := l.sweep(ctx); err != nil {
		t.Fatal(err)
	}
	if n := query[int](t, pool, "select count(*) from rate_limit_window"); n != 0 {
		t.Errorf("old windows left: %d", n)
	}
}

func TestSpendReader(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	day := domain.WindowDay.Start(time.Date(2026, 3, 5, 23, 0, 0, 0, time.UTC))
	exec(t, pool, "insert into spend_counter values ('token', $1, 'day', $2, 1.5)", tokenID, day)
	hit := domain.SpendKey{Scope: domain.ScopeToken, ID: tokenID, Window: domain.WindowDay, Start: day}
	miss := hit
	miss.Window = domain.WindowMonth
	got, err := NewSpendReader(pool).Spent(context.Background(), []domain.SpendKey{miss, hit})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[hit] != domain.USDFromFloat(1.5) || got[miss] != 0 {
		t.Errorf("spent = %v", got)
	}
}

func TestResponseCache(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	c := NewResponseCache(pool, nil)
	ctx := context.Background()
	cost, input := domain.USDFromFloat(0.01), int64(5)
	in := &domain.CachedResponse{
		StatusCode: 200, ContentType: "application/json", Body: []byte(`{"a":1}`),
		Cost: &cost, Usage: domain.Usage{Input: &input},
	}
	if err := c.Put(ctx, "k", in, time.Minute); err != nil {
		t.Fatal(err)
	}
	out, err := c.Get(ctx, "k")
	if err != nil || out == nil || string(out.Body) != string(in.Body) || *out.Cost != cost ||
		*out.Usage.Input != 5 || out.Usage.Output != nil || out.StatusCode != http.StatusOK {
		t.Fatalf("get: %+v %v", out, err)
	}
	for name, body := range map[string]string{"big": strings.Repeat("a", maxCachedBody+1), "nul": "a\x00", "binary": "\xff"} {
		if err := c.Put(ctx, name, &domain.CachedResponse{Body: []byte(body)}, time.Minute); err != nil {
			t.Fatal(err)
		}
		if out, err := c.Get(ctx, name); out != nil || err != nil {
			t.Errorf("%s must not be cached: %v", name, err)
		}
	}
	exec(t, pool, "update response_cache set expires_at = now() - interval '1 second'")
	if out, err := c.Get(ctx, "k"); out != nil || err != nil {
		t.Fatalf("expired entry served: %v", err)
	}
	if err := c.sweep(ctx); err != nil {
		t.Fatal(err)
	}
	if n := query[int](t, pool, "select count(*) from response_cache"); n != 0 {
		t.Errorf("expired rows left: %d", n)
	}
}

func TestNewPoolEscapesCredentials(t *testing.T) {
	t.Parallel()
	pool, err := NewPool(context.Background(), PoolConfig{
		Host: "::1", Port: 5432, User: "u@x", Password: "p:/?#@ %", Database: "d", SSLMode: "disable", PoolMax: 3,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	c := pool.Config()
	if c.ConnConfig.Password != "p:/?#@ %" || c.ConnConfig.User != "u@x" || c.ConnConfig.Host != "::1" || c.MaxConns != 3 {
		t.Errorf("parsed %q %q %q %d", c.ConnConfig.User, c.ConnConfig.Host, c.ConnConfig.Database, c.MaxConns)
	}
}
