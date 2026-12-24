// Package config reads the gateway's settings from the environment.
package config

import (
	"log/slog"
	"net/netip"
	"time"
)

// Postgres addresses the shared database. Its fields mirror postgres.PoolConfig
// so that the composition root can convert one into the other.
type Postgres struct {
	Host     string
	Port     int
	User     string
	Password string
	Database string
	SSLMode  string
	PoolMax  int
}

// Config is the complete runtime configuration of the gateway.
type Config struct {
	Postgres Postgres
	// EncryptionKey is the decoded 32-byte AES key shared with the console.
	EncryptionKey []byte
	// ListenAddr serves the public API.
	ListenAddr string
	// InternalAddr serves /internal for the console.
	InternalAddr   string
	InternalSecret string
	LogLevel       slog.Level
	// ShutdownDelay is how long the gateway keeps serving after its health check
	// has started to fail.
	ShutdownDelay time.Duration
	// ShutdownTimeout bounds how long open streams may drain.
	ShutdownTimeout time.Duration
	// SchemaWaitTimeout bounds how long startup waits for the console's migrations.
	SchemaWaitTimeout time.Duration
	// MaxBodyBytes bounds forms, which are mostly forwarded as they arrive.
	MaxBodyBytes int64
	// MaxJSONBytes bounds JSON bodies, which are held and searched in memory.
	MaxJSONBytes int64
	// TrustedProxies lists the peers whose forwarding headers are believed.
	TrustedProxies        []netip.Prefix
	BlockPrivateUpstreams bool
}

// LogValue implements slog.LogValuer and leaves out every secret.
func (c Config) LogValue() slog.Value {
	return slog.GroupValue(
		slog.Any("postgres", c.Postgres),
		slog.String("listen_addr", c.ListenAddr),
		slog.String("internal_addr", c.InternalAddr),
		slog.String("log_level", c.LogLevel.String()),
		slog.Duration("shutdown_delay", c.ShutdownDelay),
		slog.Duration("shutdown_timeout", c.ShutdownTimeout),
		slog.Duration("schema_wait_timeout", c.SchemaWaitTimeout),
		slog.Int64("max_body_bytes", c.MaxBodyBytes),
		slog.Int64("max_json_bytes", c.MaxJSONBytes),
		slog.Any("trusted_proxies", c.TrustedProxies),
		slog.Bool("block_private_upstreams", c.BlockPrivateUpstreams),
	)
}

// LogValue implements slog.LogValuer and leaves out the password.
func (p Postgres) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("host", p.Host),
		slog.Int("port", p.Port),
		slog.String("user", p.User),
		slog.String("database", p.Database),
		slog.String("sslmode", p.SSLMode),
		slog.Int("pool_max", p.PoolMax),
	)
}
