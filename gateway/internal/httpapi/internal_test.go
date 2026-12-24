package httpapi_test

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/catalog"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
	"github.com/p-arndt/uprox/gateway/internal/httpapi"
)

const internalSecret = "0123456789012345678901234567890123456789"

// lateConfig learns about a connection only when it is reloaded.
type lateConfig struct {
	snap  *domain.Snapshot
	loads int
}

func (l *lateConfig) Snapshot() *domain.Snapshot { return l.snap }

func (l *lateConfig) Load(context.Context) error {
	l.loads++
	next := *l.snap
	next.Connections = append(next.Connections, &domain.Connection{ID: "late", Slug: "late"})
	l.snap = &next
	return nil
}

type listerFunc func(*domain.Connection) ([]string, error)

func (f listerFunc) List(_ context.Context, c *domain.Connection) ([]string, error) { return f(c) }

func TestInternalAPI(t *testing.T) {
	t.Parallel()
	snap := newSnapshot()
	snap.Teams["team"].Limits.MonthlyBudget = new(10 * domain.Dollar)
	key := domain.SpendKey{Scope: domain.ScopeTeam, ID: "team", Window: domain.WindowMonth, Start: domain.WindowMonth.Start(time.Now())}
	config := &lateConfig{snap: snap}
	api := httpapi.NewInternal(httpapi.InternalOptions{
		Secret: internalSecret, Metrics: metrics.New(), Log: slog.New(slog.DiscardHandler),
		Inspector: &gateway.Inspector{
			Config: config, Reload: config, Log: slog.New(slog.DiscardHandler),
			Spend:   &memorySpend{spent: map[domain.SpendKey]domain.USD{key: 3 * domain.Dollar}},
			Catalog: staticCatalog{"id-openai": {"gpt-6"}},
			Lister: listerFunc(func(c *domain.Connection) ([]string, error) {
				switch c.ID {
				case "late":
					return []string{"m"}, nil
				case "id-openai":
					return nil, &catalog.StatusError{Status: http.StatusUnauthorized}
				default:
					return nil, errors.New("dial: PROVIDERKEY")
				}
			}),
		},
	})
	call := func(method, path, secret string) (int, string) {
		req := httptest.NewRequest(method, path, http.NoBody)
		if secret != "" {
			req.Header.Set("Authorization", "Bearer "+secret)
		}
		rec := httptest.NewRecorder()
		api.ServeHTTP(rec, req)
		body, _ := io.ReadAll(rec.Body)
		return rec.Code, string(body)
	}
	for _, secret := range []string{"", "x", internalSecret + "x", internalSecret[1:]} {
		for _, path := range []string{"/internal/models", "/internal/metrics", "/nothing"} {
			if code, _ := call(http.MethodGet, path, secret); code != http.StatusUnauthorized {
				t.Errorf("%s with secret %q: %d", path, secret, code)
			}
		}
	}
	tests := []struct {
		method, path string
		status       int
		want         string
	}{
		{"GET", "/internal/tokens/token/effective", 200, `"budgets":[{"window":"month","limitUsd":10,"source":{"scope":"team","id":"team","name":"Data"},"spentUsd":3}]`},
		{"GET", "/internal/projects/project/effective", 200, `"spentUsd":3`},
		{"GET", "/internal/tokens/none/effective", 404, "not found"},
		{"GET", "/internal/projects/none/effective", 404, "not found"},
		{"POST", "/internal/connections/late/test", 200, `{"models":["m"],"ok":true}`},
		{"POST", "/internal/connections/id-openai/test", 200, `"error":"The provider rejected the key"`},
		{"POST", "/internal/connections/id-gemini/test", 200, `{"error":"The provider could not be reached","ok":false}`},
		{"POST", "/internal/connections/none/test", 404, "not found"},
		{"GET", "/internal/models", 200, `{"connections":[{"id":"id-openai","models":["gpt-6"]},{"id":"id-anthropic","models":[]}`},
		{"GET", "/internal/metrics", 200, "uprox_active_streams 0"},
		{"GET", "/v1/models", 404, "Unknown route"},
	}
	for _, tt := range tests {
		if code, body := call(tt.method, tt.path, internalSecret); code != tt.status || !strings.Contains(body, tt.want) {
			t.Errorf("%s: %d %s", tt.path, code, body)
		}
	}
}

func TestEmptyInternalSecretRefusesEveryone(t *testing.T) {
	t.Parallel()
	api := httpapi.NewInternal(httpapi.InternalOptions{Inspector: &gateway.Inspector{}, Log: slog.New(slog.DiscardHandler)})
	req := httptest.NewRequest(http.MethodGet, "/internal/models", http.NoBody)
	req.Header.Set("Authorization", "Bearer ")
	rec := httptest.NewRecorder()
	api.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Errorf("status %d", rec.Code)
	}
}

func TestHealth(t *testing.T) {
	t.Parallel()
	for name, tt := range map[string]struct {
		loaded time.Time
		want   int
	}{
		"fresh": {time.Now(), 200}, "stale": {time.Now().Add(-time.Hour), 200}, "never": {time.Time{}, 503},
	} {
		api := httpapi.NewPublic(httpapi.PublicOptions{
			Config: staticConfig{&domain.Snapshot{LoadedAt: tt.loaded}}, Log: slog.New(slog.DiscardHandler), Service: gateway.New(gateway.Deps{}),
		})
		rec := httptest.NewRecorder()
		api.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", http.NoBody))
		if rec.Code != tt.want {
			t.Errorf("%s: %d", name, rec.Code)
		}
		api.Drain()
		rec = httptest.NewRecorder()
		api.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/healthz", http.NoBody))
		if rec.Code != http.StatusServiceUnavailable {
			t.Errorf("%s while draining: %d", name, rec.Code)
		}
	}
}

func TestClientIP(t *testing.T) {
	t.Parallel()
	trusted := []netip.Prefix{netip.MustParsePrefix("10.0.0.0/8")}
	tests := map[string]struct {
		peer, forwarded, want string
		trusted               []netip.Prefix
	}{
		"direct":                {"1.2.3.4:5", "9.9.9.9", "1.2.3.4", trusted},
		"nobody is trusted":     {"10.0.0.1:5", "9.9.9.9", "10.0.0.1", nil},
		"behind the proxy":      {"10.0.0.1:5", "9.9.9.9", "9.9.9.9", trusted},
		"forged first hop":      {"10.0.0.1:5", "6.6.6.6, 9.9.9.9", "9.9.9.9", trusted},
		"two proxies":           {"10.0.0.1:5", "9.9.9.9, 10.0.0.2", "9.9.9.9", trusted},
		"garbage":               {"10.0.0.1:5", "x", "10.0.0.1", trusted},
		"mapped address":        {"[::ffff:10.0.0.1]:5", "9.9.9.9", "9.9.9.9", trusted},
		"proxy without address": {"10.0.0.1:5", "", "10.0.0.1", trusted},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			logs := &lockedBuffer{}
			api := httpapi.NewPublic(httpapi.PublicOptions{
				Config: staticConfig{&domain.Snapshot{}}, Service: gateway.New(gateway.Deps{}),
				Log: slog.New(slog.NewTextHandler(logs, nil)), TrustedProxies: tt.trusted,
			})
			req := httptest.NewRequest(http.MethodGet, "/sk-secret?key=sk-secret", http.NoBody)
			req.RemoteAddr = tt.peer
			req.Header.Set("X-Forwarded-For", tt.forwarded)
			api.ServeHTTP(httptest.NewRecorder(), req)
			if !strings.Contains(logs.String(), "ip="+tt.want+"\n") || strings.Contains(logs.String(), "sk-secret") {
				t.Errorf("logged %s", logs.String())
			}
		})
	}
}
