package httpapi_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/budget"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
	"github.com/p-arndt/uprox/gateway/internal/httpapi"
)

const (
	clientToken = "uprox-CLIENTTOKEN"
	otherToken  = "uprox-OTHERTOKEN"
	providerKey = "PROVIDERKEY"
	prompt      = "PROMPTMARKER"
	answer      = "ANSWERMARKER"
)

// received is one request as the fake provider saw it.
type received struct {
	host, method, path, query string
	header                    http.Header
	body                      string
}

// harness is the whole gateway on fakes for everything outside the process.
type harness struct {
	t        *testing.T
	url      string
	snap     *domain.Snapshot
	service  *gateway.Service
	recorder *memoryRecorder
	limiter  *fakeLimiter
	cache    *memoryCache
	spend    *memorySpend
	files    *memoryFiles
	logs     *lockedBuffer
	provider atomic.Pointer[http.HandlerFunc]

	mu   sync.Mutex
	seen []received
}

func hashOf(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

func newSnapshot() *domain.Snapshot {
	price := domain.Price{Input: 1000, Output: 2000, MaxOutputTokens: 5000}
	connection := func(slug string, kind domain.ProviderKind) *domain.Connection {
		return &domain.Connection{ID: domain.ID("id-" + slug), Slug: slug, Provider: kind, EncryptedKey: "sealed:" + providerKey}
	}
	custom := connection("local", domain.ProviderCustom)
	custom.BaseURL = "http://local.test/v1"
	return &domain.Snapshot{
		LoadedAt: time.Now(),
		Teams:    map[domain.ID]*domain.Team{"team": {ID: "team", Name: "Data"}},
		Projects: map[domain.ID]*domain.Project{
			"project": {ID: "project", TeamID: "team", Name: "Billing bot"},
			"other":   {ID: "other", TeamID: "team", Name: "Other"},
		},
		TokensByHash: map[string]*domain.Token{
			hashOf(clientToken): {ID: "token", ProjectID: "project", Name: "ci"},
			hashOf(otherToken):  {ID: "token2", ProjectID: "other", Name: "other"},
		},
		Connections: []*domain.Connection{
			connection("openai", domain.ProviderOpenAI), connection("anthropic", domain.ProviderAnthropic),
			connection("gemini", domain.ProviderGemini), custom,
		},
		Aliases: map[string]domain.Alias{
			"smart": {Name: "smart", Targets: []string{"openai/gpt-6", "anthropic/claude-opus"}},
			"audio": {Name: "audio", Targets: []string{"openai/whisper", "local/whisper"}},
		},
		Prices: map[string]domain.Price{"gpt-": price, "claude-": price, "gemini-": price},
	}
}

func (h *harness) token() *domain.Token { return h.snap.TokensByHash[hashOf(clientToken)] }

type staticConfig struct{ snap *domain.Snapshot }

func (s staticConfig) Snapshot() *domain.Snapshot { return s.snap }

type staticCatalog map[domain.ID][]string

func (s staticCatalog) Models(id domain.ID) ([]string, bool) {
	models, ok := s[id]
	return models, ok
}

type openKeys struct{}

func (openKeys) Open(sealed string) (string, error) {
	key, ok := strings.CutPrefix(sealed, "sealed:")
	if !ok {
		return "", errors.New("bad seal")
	}
	return key, nil
}

// divert sends every provider call to the fake, keeping the intended host.
type divert struct {
	client *http.Client
	to     string
}

func (d divert) Do(req *http.Request) (*http.Response, error) {
	out := req.Clone(req.Context())
	out.Header.Set("X-Test-Host", req.URL.Host)
	out.URL.Scheme, out.URL.Host, out.Host = "http", d.to, ""
	return d.client.Do(out)
}

type memorySpend struct {
	mu    sync.Mutex
	spent map[domain.SpendKey]domain.USD
	err   error
}

func (m *memorySpend) Spent(_ context.Context, keys []domain.SpendKey) (map[domain.SpendKey]domain.USD, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make(map[domain.SpendKey]domain.USD)
	for _, k := range keys {
		out[k] = m.spent[k]
	}
	return out, m.err
}

// memoryRecorder commits every record at once.
type memoryRecorder struct {
	spend    *memorySpend
	observer gateway.FlushObserver
	full     atomic.Bool
	mu       sync.Mutex
	records  []domain.RequestRecord
}

func (m *memoryRecorder) Accepting() bool { return !m.full.Load() }

func (m *memoryRecorder) Record(rec domain.RequestRecord) error {
	if m.full.Load() {
		return gateway.ErrQueueFull
	}
	m.mu.Lock()
	m.records = append(m.records, rec)
	m.mu.Unlock()
	if rec.Cost != nil {
		m.spend.mu.Lock()
		for _, k := range rec.SpendKeys() {
			m.spend.spent[k] += *rec.Cost
		}
		m.spend.mu.Unlock()
	}
	m.observer.Flushed([]domain.RequestRecord{rec})
	return nil
}

type fakeLimiter struct {
	decision gateway.RateDecision
	err      error
	calls    atomic.Int32
}

func (f *fakeLimiter) Allow(context.Context, domain.ID, int) (gateway.RateDecision, error) {
	f.calls.Add(1)
	return f.decision, f.err
}

type memoryCache struct {
	mu      sync.Mutex
	entries map[string]*domain.CachedResponse
}

func (m *memoryCache) Get(_ context.Context, key string) (*domain.CachedResponse, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.entries[key], nil
}

func (m *memoryCache) Put(_ context.Context, key string, resp *domain.CachedResponse, _ time.Duration) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.entries[key] = resp
	return nil
}

// memoryFiles maps connection and file to the owning project.
type memoryFiles struct {
	mu       sync.Mutex
	owners   map[[2]string]domain.ID
	lookups  int
	claimErr error
	readErr  error
}

func (m *memoryFiles) Claim(ctx context.Context, connection, project domain.ID, file string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.claimErr != nil {
		return m.claimErr
	}
	m.owners[[2]string{string(connection), file}] = project
	return ctx.Err()
}

func (m *memoryFiles) Owned(_ context.Context, connection, project domain.ID, files []string) (map[string]bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.lookups++
	out := make(map[string]bool)
	for _, file := range files {
		if owner, ok := m.owners[[2]string{string(connection), file}]; ok && owner == project {
			out[file] = true
		}
	}
	return out, m.readErr
}

func (m *memoryFiles) Release(_ context.Context, connection, _ domain.ID, file string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.owners, [2]string{string(connection), file})
	return nil
}

// own gives a file on the OpenAI connection to a project.
func (h *harness) own(project domain.ID, files ...string) {
	for _, file := range files {
		h.files.owners[[2]string{"id-openai", file}] = project
	}
}

type lockedBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buf.String()
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{
		t: t, snap: newSnapshot(), logs: &lockedBuffer{},
		limiter: &fakeLimiter{decision: gateway.RateDecision{Allowed: true}},
		cache:   &memoryCache{entries: make(map[string]*domain.CachedResponse)},
		spend:   &memorySpend{spent: make(map[domain.SpendKey]domain.USD)},
		files:   &memoryFiles{owners: make(map[[2]string]domain.ID)},
	}
	fake := httptest.NewServer(http.HandlerFunc(h.serveProvider))
	log := slog.New(slog.NewJSONHandler(h.logs, &slog.HandlerOptions{Level: slog.LevelDebug}))
	ledger := budget.NewLedger(h.spend, time.Now)
	h.recorder = &memoryRecorder{spend: h.spend, observer: ledger}
	config := staticConfig{h.snap}
	h.service = gateway.New(gateway.Deps{
		Config: config, Limiter: h.limiter, Recorder: h.recorder, Budgets: ledger, Cache: h.cache, Keys: openKeys{}, FileOwners: h.files,
		Catalog: staticCatalog{
			"id-openai": {"gpt-6", "gpt-6-mini"}, "id-anthropic": {"claude-opus"},
			"id-gemini": {"gemini-pro"}, "id-local": {"gpt-6", "llama"},
		},
		Upstream: divert{client: fake.Client(), to: strings.TrimPrefix(fake.URL, "http://")},
		Metrics:  metrics.New(), Log: log, KeepAlive: 50 * time.Millisecond,
	})
	public := httpapi.NewPublic(httpapi.PublicOptions{Service: h.service, Config: config, Log: log, MaxBodyBytes: 1 << 20, MaxJSONBytes: 1 << 19, ReadPause: 300 * time.Millisecond})
	srv := httptest.NewServer(public)
	h.url = srv.URL
	t.Cleanup(func() {
		srv.Close()
		if err := public.Wait(context.Background()); err != nil {
			t.Error(err)
		}
		fake.Close()
		h.checkSecrets()
	})
	return h
}

// checkSecrets runs after every test, whatever it was about.
func (h *harness) checkSecrets() {
	logs := h.logs.String()
	for _, secret := range []string{clientToken, otherToken, providerKey, prompt, answer} {
		if strings.Contains(logs, secret) {
			h.t.Errorf("%s was logged", secret)
		}
	}
	for _, rec := range h.recorder.records {
		for _, secret := range []string{clientToken, providerKey, prompt, answer} {
			if strings.Contains(rec.Detail, secret) {
				h.t.Errorf("%s is in the request log: %s", secret, rec.Detail)
			}
		}
	}
	for _, r := range h.seen {
		for name, values := range r.header {
			if strings.Contains(strings.Join(values, ","), clientToken) {
				h.t.Errorf("the client token reached the provider in %s", name)
			}
		}
		if strings.Contains(r.query, clientToken) {
			h.t.Error("the client token reached the provider in the query")
		}
	}
}

func (h *harness) serveProvider(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(r.Body)
	if err != nil {
		return
	}
	h.mu.Lock()
	h.seen = append(h.seen, received{
		host: r.Header.Get("X-Test-Host"), method: r.Method, path: r.URL.Path, query: r.URL.RawQuery,
		header: r.Header.Clone(), body: string(body),
	})
	h.mu.Unlock()
	w.Header().Set("Set-Cookie", "provider=1")
	w.Header().Set("X-Request-Id", "provider-request")
	(*h.provider.Load())(w, r)
}

// answers makes the fake provider reply with a fixed body.
func (h *harness) answers(status int, contentType, body string) {
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", contentType)
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	})
}

func (h *harness) answersWith(f http.HandlerFunc) { h.provider.Store(&f) }

func (h *harness) requests() []received {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]received(nil), h.seen...)
}

func (h *harness) lastRecord() domain.RequestRecord {
	h.t.Helper()
	h.recorder.mu.Lock()
	defer h.recorder.mu.Unlock()
	if len(h.recorder.records) == 0 {
		h.t.Fatal("nothing was recorded")
	}
	return h.recorder.records[len(h.recorder.records)-1]
}

type reply struct {
	status int
	header http.Header
	body   string
}

func (h *harness) do(method, path, body string, header map[string]string) reply {
	h.t.Helper()
	all := map[string]string{"Authorization": "Bearer " + clientToken}
	maps.Copy(all, header)
	req, err := http.NewRequestWithContext(h.t.Context(), method, h.url+path, strings.NewReader(body))
	if err != nil {
		h.t.Fatal(err)
	}
	for k, v := range all {
		if v != "" {
			req.Header.Set(k, v)
		}
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		h.t.Fatal(err)
	}
	defer resp.Body.Close()
	out, err := io.ReadAll(resp.Body)
	if err != nil {
		h.t.Fatal(err)
	}
	return reply{resp.StatusCode, resp.Header, string(out)}
}

func (h *harness) post(path, body string) reply {
	h.t.Helper()
	return h.do(http.MethodPost, path, body, nil)
}
