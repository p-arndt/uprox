package config

import (
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	encryptionKeyBytes   = 32
	minInternalSecretLen = 32
	// maxSeconds keeps a configured number of seconds inside time.Duration.
	maxSeconds = 365 * 24 * 60 * 60
)

var sslModes = []string{"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}

// Load reads the configuration through getenv and reports every problem at once.
// Error messages never contain the value of a secret.
func Load(getenv func(string) string) (Config, error) {
	r := &reader{getenv: getenv}
	c := Config{
		Postgres: Postgres{
			Host:     r.required("POSTGRES_HOST"),
			Port:     int(r.integer("POSTGRES_PORT", 5432, 65535)),
			User:     r.required("POSTGRES_USER"),
			Password: r.required("POSTGRES_PASSWORD"),
			Database: r.required("POSTGRES_DB"),
			SSLMode:  r.oneOf("POSTGRES_SSLMODE", "prefer", sslModes),
			PoolMax:  int(r.integer("POSTGRES_POOL_MAX", 10, math.MaxInt32)),
		},
		EncryptionKey:         r.encryptionKey("ENCRYPTION_KEY"),
		ListenAddr:            r.optional("LISTEN_ADDR", ":8080"),
		InternalAddr:          r.optional("INTERNAL_ADDR", "127.0.0.1:8081"),
		InternalSecret:        r.secret("INTERNAL_SECRET", minInternalSecretLen),
		LogLevel:              r.logLevel("LOG_LEVEL"),
		ShutdownDelay:         r.secondsOrNone("SHUTDOWN_DELAY", 5),
		ShutdownTimeout:       r.seconds("SHUTDOWN_TIMEOUT", 120),
		SchemaWaitTimeout:     r.seconds("SCHEMA_WAIT_TIMEOUT", 60),
		MaxBodyBytes:          r.integer("MAX_BODY_BYTES", 64<<20, math.MaxInt64),
		MaxJSONBytes:          r.integer("MAX_JSON_BYTES", 32<<20, math.MaxInt64),
		TrustedProxies:        r.prefixes("TRUSTED_PROXIES"),
		BlockPrivateUpstreams: r.boolean("BLOCK_PRIVATE_UPSTREAMS"),
	}
	if err := errors.Join(r.errs...); err != nil {
		return Config{}, fmt.Errorf("invalid configuration: %w", err)
	}
	return c, nil
}

// reader collects problems so that one start reports all of them.
type reader struct {
	getenv func(string) string
	errs   []error
}

func (r *reader) fail(name, format string, args ...any) {
	r.errs = append(r.errs, fmt.Errorf("%s "+format, append([]any{name}, args...)...))
}

func (r *reader) optional(name, fallback string) string {
	if v := strings.TrimSpace(r.getenv(name)); v != "" {
		return v
	}
	return fallback
}

// required keeps the value untouched because a password may contain spaces.
func (r *reader) required(name string) string {
	v := r.getenv(name)
	if v == "" {
		r.fail(name, "is not set")
	}
	return v
}

func (r *reader) secret(name string, minLen int) string {
	v := r.required(name)
	if v != "" && len(v) < minLen {
		r.fail(name, "must be at least %d characters", minLen)
	}
	return v
}

func (r *reader) integer(name string, fallback, limit int64) int64 {
	v := r.optional(name, "")
	if v == "" {
		return fallback
	}
	n, err := strconv.ParseInt(v, 10, 64)
	if err != nil || n <= 0 || n > limit {
		r.fail(name, "must be an integer between 1 and %d, got %q", limit, v)
		return fallback
	}
	return n
}

func (r *reader) seconds(name string, fallback int64) time.Duration {
	return time.Duration(r.integer(name, fallback, maxSeconds)) * time.Second
}

// secondsOrNone also accepts 0, which turns the wait off.
func (r *reader) secondsOrNone(name string, fallback int64) time.Duration {
	if r.optional(name, "") == "0" {
		return 0
	}
	return r.seconds(name, fallback)
}

func (r *reader) oneOf(name, fallback string, allowed []string) string {
	v := r.optional(name, fallback)
	if !slices.Contains(allowed, v) {
		r.fail(name, "must be one of %s, got %q", strings.Join(allowed, ", "), v)
	}
	return v
}

func (r *reader) boolean(name string) bool {
	v := r.optional(name, "false")
	b, err := strconv.ParseBool(v)
	if err != nil {
		r.fail(name, "must be true or false, got %q", v)
	}
	return b
}

func (r *reader) logLevel(name string) slog.Level {
	var level slog.Level
	v := r.optional(name, "info")
	if err := level.UnmarshalText([]byte(v)); err != nil {
		r.fail(name, "must be debug, info, warn or error, got %q", v)
	}
	return level
}

// encryptionKey accepts padded and unpadded base64, as the console does.
func (r *reader) encryptionKey(name string) []byte {
	v := r.required(name)
	if v == "" {
		return nil
	}
	key, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(strings.TrimSpace(v), "="))
	if err != nil || len(key) != encryptionKeyBytes {
		r.fail(name, "must be base64 of %d bytes", encryptionKeyBytes)
		return nil
	}
	return key
}

func (r *reader) prefixes(name string) []netip.Prefix {
	var out []netip.Prefix
	for part := range strings.SplitSeq(r.getenv(name), ",") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		p, err := netip.ParsePrefix(part)
		if err != nil {
			r.fail(name, "holds %q, which is not a CIDR", part)
			continue
		}
		out = append(out, p.Masked())
	}
	return out
}
