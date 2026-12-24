package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/p-arndt/uprox/gateway/internal/config"
	"github.com/p-arndt/uprox/gateway/internal/secretbox"
)

const (
	testToken  = "smoke-token"
	testSecret = "0123456789012345678901234567890123456789"
)

// newDatabase returns a migrated database and the environment to reach it.
func newDatabase(t *testing.T) (*pgx.Conn, map[string]string) {
	t.Helper()
	dsn := os.Getenv("UPROX_TEST_DSN")
	if dsn == "" {
		t.Skip("UPROX_TEST_DSN is not set")
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	name := "uprox_gw_" + strings.ToLower(rand.Text())
	if _, err := admin.Exec(ctx, "create database "+name); err != nil {
		t.Fatal(err)
	}
	u, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	u.Path = "/" + name
	db, err := pgx.Connect(ctx, u.String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_ = db.Close(ctx)
		if _, err := admin.Exec(ctx, "drop database "+name+" with (force)"); err != nil {
			t.Error(err)
		}
		_ = admin.Close(ctx)
	})
	migrations, err := filepath.Glob("../../../drizzle/*.sql")
	if err != nil || len(migrations) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	for _, path := range migrations {
		sql, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(ctx, string(sql)); err != nil {
			t.Fatal(err)
		}
	}
	password, _ := u.User.Password()
	return db, map[string]string{
		"POSTGRES_HOST": u.Hostname(), "POSTGRES_PORT": u.Port(), "POSTGRES_USER": u.User.Username(),
		"POSTGRES_PASSWORD": password, "POSTGRES_DB": name, "POSTGRES_SSLMODE": "disable",
		"ENCRYPTION_KEY": base64.StdEncoding.EncodeToString(make([]byte, 32)), "INTERNAL_SECRET": testSecret,
		"LISTEN_ADDR": "127.0.0.1:0", "INTERNAL_ADDR": "127.0.0.1:0",
	}
}

func seed(t *testing.T, db *pgx.Conn, env map[string]string, providerURL string) {
	t.Helper()
	box, err := secretbox.New(env["ENCRYPTION_KEY"])
	if err != nil {
		t.Fatal(err)
	}
	key, err := box.Seal("provider-key")
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(testToken))
	const id = "00000000-0000-0000-0000-00000000000"
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{"insert into team (id, name, slug) values ($1, 'D', 'd')", []any{id + "1"}},
		{"insert into project (id, team_id, name, slug, daily_budget_usd) values ($1, $2, 'Billing bot', 'p', 0.03)", []any{id + "2", id + "1"}},
		{"insert into token (id, project_id, name, display, hashed_token) values ($1, $2, 'ci', 'x', $3)", []any{id + "3", id + "2", hex.EncodeToString(sum[:])}},
		{"insert into model_price (is_default, model, input_per_mtok, output_per_mtok) values (true, 'mock', 1000, 2000)", nil},
		{"insert into provider_connection (id, slug, provider, label, base_url, encrypted_key) values ($1, 'local', 'custom', 'l', $2, $3)", []any{id + "4", providerURL, key}},
	} {
		if _, err := db.Exec(t.Context(), q.sql, q.args...); err != nil {
			t.Fatalf("%v\n%s", err, q.sql)
		}
	}
}

func fetch(t *testing.T, method, address, token, contentType, body string) (int, string) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), method, address, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", contentType)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(out)
}

// TestProcessOnRealDatabase runs the wired process: configuration, a translated
// request, its budget, the console's questions and the flush at shutdown.
func TestProcessOnRealDatabase(t *testing.T) {
	t.Parallel()
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer provider-key" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if r.Method == http.MethodGet {
			_, _ = io.WriteString(w, `{"data":[{"id":"mock"}]}`)
			return
		}
		_, _ = io.WriteString(w, `{"id":"c","object":"chat.completion","model":"mock","choices":[{"index":0,"message":{"role":"assistant","content":"hello"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5}}`)
	}))
	defer provider.Close()
	db, env := newDatabase(t)
	seed(t, db, env, provider.URL)

	cfg, err := config.Load(func(name string) string { return env[name] })
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer // read only after the process has stopped
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	a, err := build(ctx, cfg, slog.New(slog.NewJSONHandler(&logs, nil)))
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- a.run(ctx) }()
	public := "http://" + a.servers[0].socket.Addr().String()
	internal := "http://" + a.servers[1].socket.Addr().String()

	const message = `{"model":"mock","max_tokens":5,"messages":[{"role":"user","content":"hi"}]}`
	// each answer costs 2 cents of a budget of 3
	for i, want := range []int{200, 200, 402} {
		code, body := fetch(t, http.MethodPost, public+"/v1/messages", testToken, "application/json", message)
		if code != want || (want == 200) != strings.Contains(body, `"text":"hello"`) {
			t.Errorf("request %d: %d %s", i, code, body)
		}
	}
	const id = "00000000-0000-0000-0000-00000000000"
	if code, body := fetch(t, http.MethodPost, internal+"/internal/connections/"+id+"4/test", testSecret, "", ""); code != 200 || !strings.Contains(body, `"ok":true`) {
		t.Errorf("connection test: %d %s", code, body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		code, body := fetch(t, http.MethodGet, internal+"/internal/tokens/"+id+"3/effective", testSecret, "", "")
		if code == 200 && strings.Contains(body, `"spentUsd":0.04`) {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("spend never showed up: %d %s", code, body)
		}
		time.Sleep(50 * time.Millisecond)
	}
	if _, err := db.Exec(ctx, "update token set revoked_at = now()"); err != nil {
		t.Fatal(err)
	}
	for {
		if code, _ := fetch(t, http.MethodGet, public+"/v1/models", testToken, "", ""); code == http.StatusUnauthorized {
			break
		}
		if time.Now().After(deadline.Add(5 * time.Second)) {
			t.Fatal("a revoked token keeps working")
		}
		time.Sleep(50 * time.Millisecond)
	}

	cancel()
	if err := <-done; err != nil {
		t.Errorf("shutdown: %v", err)
	}
	var ok, denied int
	var detail string
	if err := db.QueryRow(t.Context(), `select count(*) filter (where status = 'ok' and cost_usd = 0.02),
		count(*) filter (where status_code = 402), max(detail) filter (where status_code = 402) from request_log`).Scan(&ok, &denied, &detail); err != nil {
		t.Fatal(err)
	}
	if ok != 2 || denied != 1 || detail != `Daily budget of project "Billing bot" is used up ($0.03)` {
		t.Errorf("request log: %d answered, %d denied, detail %q", ok, denied, detail)
	}
	for _, secret := range []string{testToken, testSecret, "provider-key", env["ENCRYPTION_KEY"]} {
		if strings.Contains(logs.String(), secret) {
			t.Errorf("a secret was logged: %s", secret)
		}
	}
}
