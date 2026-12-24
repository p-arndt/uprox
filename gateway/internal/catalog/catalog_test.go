package catalog

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

type config struct {
	snap atomic.Pointer[domain.Snapshot]
}

func (c *config) Snapshot() *domain.Snapshot { return c.snap.Load() }

func (c *config) set(connections ...*domain.Connection) {
	c.snap.Store(&domain.Snapshot{Connections: connections})
}

type plainKeys struct{}

func (plainKeys) Open(sealed string) (string, error) {
	return strings.TrimPrefix(sealed, "sealed-"), nil
}

func TestRefreshKeepsTheLastGoodList(t *testing.T) {
	t.Parallel()
	var down atomic.Bool
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if down.Load() || r.Header.Get("Authorization") != "Bearer secret" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_, _ = io.WriteString(w, `{"data":[{"id":"a"},{"id":"b"}]}`)
	}))
	defer srv.Close()
	conn := &domain.Connection{ID: "c", Slug: "c", Provider: domain.ProviderCustom, BaseURL: srv.URL, EncryptedKey: "sealed-secret"}
	cfg := &config{}
	cfg.set(conn)
	c := New(cfg, srv.Client(), plainKeys{}, slog.New(slog.DiscardHandler))
	now := time.Now()
	c.now = func() time.Time { return now }

	if _, ok := c.Models("c"); ok {
		t.Fatal("a connection that was never listed is reported as known")
	}
	c.refresh(t.Context())
	c.refresh(t.Context())
	if got, ok := c.Models("c"); !ok || !slices.Equal(got, []string{"a", "b"}) || calls.Load() != 1 {
		t.Fatalf("models %v after %d calls", got, calls.Load())
	}

	down.Store(true)
	now = now.Add(refreshEvery)
	c.refresh(t.Context())
	if got, _ := c.Models("c"); len(got) != 2 {
		t.Errorf("a failed refresh dropped the list: %v", got)
	}
	if c.Entries()["c"].Err == nil {
		t.Error("the failure is not reported")
	}

	changed := *conn
	changed.EncryptedKey = "sealed-other"
	before := calls.Load()
	cfg.set(&changed)
	c.refresh(t.Context())
	if calls.Load() != before+1 {
		t.Error("a changed connection was not listed again")
	}

	cfg.set()
	c.refresh(context.Background())
	if _, ok := c.Models("c"); ok {
		t.Error("a deleted connection is still listed")
	}
}
