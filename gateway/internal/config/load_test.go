package config_test

import (
	"bytes"
	"encoding/base64"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/config"
)

func validEnv() map[string]string {
	return map[string]string{
		"POSTGRES_HOST":     "db",
		"POSTGRES_USER":     "uprox",
		"POSTGRES_PASSWORD": "pg-secret-value",
		"POSTGRES_DB":       "uprox",
		"ENCRYPTION_KEY":    base64.StdEncoding.EncodeToString(bytes.Repeat([]byte{7}, 32)),
		"INTERNAL_SECRET":   strings.Repeat("s", 32),
	}
}

func load(env map[string]string) (config.Config, error) {
	return config.Load(func(k string) string { return env[k] })
}

func TestLoadDefaults(t *testing.T) {
	t.Parallel()
	c, err := load(validEnv())
	if err != nil {
		t.Fatal(err)
	}
	if c.Postgres.Port != 5432 || c.Postgres.SSLMode != "prefer" || c.Postgres.PoolMax != 10 {
		t.Errorf("postgres defaults: %v", c.Postgres.LogValue())
	}
	if c.ListenAddr != ":8080" || c.InternalAddr != "127.0.0.1:8081" || c.ShutdownDelay != 5*time.Second || c.ShutdownTimeout != 2*time.Minute ||
		c.MaxBodyBytes != 64<<20 || c.MaxJSONBytes != 32<<20 || c.TrustedProxies != nil || c.BlockPrivateUpstreams || len(c.EncryptionKey) != 32 {
		t.Errorf("defaults: %v", c.LogValue())
	}
}

func TestLoadAcceptsNoShutdownDelay(t *testing.T) {
	t.Parallel()
	env := validEnv()
	env["SHUTDOWN_DELAY"] = "0"
	if c, err := load(env); err != nil || c.ShutdownDelay != 0 {
		t.Errorf("got %v, %v", c.ShutdownDelay, err)
	}
}

func TestLoadRejects(t *testing.T) {
	t.Parallel()
	tests := []struct{ name, key, value string }{
		{"missing host", "POSTGRES_HOST", ""},
		{"port range", "POSTGRES_PORT", "70000"},
		{"ssl mode", "POSTGRES_SSLMODE", "yes"},
		{"pool", "POSTGRES_POOL_MAX", "0"},
		{"short key", "ENCRYPTION_KEY", "c2hvcnQ="},
		{"short secret", "INTERNAL_SECRET", "short"},
		{"level", "LOG_LEVEL", "loud"},
		{"delay", "SHUTDOWN_DELAY", "-1"},
		{"timeout", "SHUTDOWN_TIMEOUT", "-1"},
		{"body", "MAX_BODY_BYTES", "64MB"},
		{"json body", "MAX_JSON_BYTES", "0"},
		{"proxy", "TRUSTED_PROXIES", "10.0.0.0/8,nonsense"},
		{"bool", "BLOCK_PRIVATE_UPSTREAMS", "maybe"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			env := validEnv()
			env[tt.key] = tt.value
			if _, err := load(env); err == nil || !strings.Contains(err.Error(), tt.key) {
				t.Fatalf("want an error naming %s, got %v", tt.key, err)
			}
		})
	}
}

func TestLoadReportsEveryProblem(t *testing.T) {
	t.Parallel()
	_, err := load(map[string]string{})
	for _, key := range []string{"POSTGRES_HOST", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "ENCRYPTION_KEY", "INTERNAL_SECRET"} {
		if err == nil || !strings.Contains(err.Error(), key) {
			t.Errorf("error does not name %s: %v", key, err)
		}
	}
}

func TestLogValueHidesSecrets(t *testing.T) {
	t.Parallel()
	env := validEnv()
	c, err := load(env)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	log := slog.New(slog.NewJSONHandler(&out, nil))
	log.Info("start", "config", c, "postgres", c.Postgres)
	for _, secret := range []string{env["POSTGRES_PASSWORD"], env["INTERNAL_SECRET"], env["ENCRYPTION_KEY"], "EncryptionKey"} {
		if strings.Contains(out.String(), secret) {
			t.Errorf("log output leaks %q", secret)
		}
	}
}

func FuzzLoad(f *testing.F) {
	f.Add("5432", "10.0.0.0/8, ::1/128", "info", "YWJj")
	f.Add("-1", ",,", "DEBUG+2", "===")
	f.Fuzz(func(t *testing.T, port, proxies, level, key string) {
		env := validEnv()
		env["POSTGRES_PORT"], env["TRUSTED_PROXIES"], env["LOG_LEVEL"], env["ENCRYPTION_KEY"] = port, proxies, level, key
		c, err := load(env)
		if err == nil && len(c.EncryptionKey) != 32 {
			t.Fatalf("accepted a key of %d bytes", len(c.EncryptionKey))
		}
	})
}
