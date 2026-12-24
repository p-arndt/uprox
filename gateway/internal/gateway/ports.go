// Package gateway runs a request through authentication, routing, limits, the
// upstream call and accounting. It depends on the interfaces in this file only;
// Postgres and HTTP live behind them.
package gateway

import (
	"context"
	"errors"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// ConfigSource returns the current configuration. It never blocks.
type ConfigSource interface {
	Snapshot() *domain.Snapshot
}

// ModelCatalog knows which models a connection listed most recently.
type ModelCatalog interface {
	// Models returns false when the connection has not been listed yet.
	Models(connection domain.ID) ([]string, bool)
}

// RateDecision is the outcome of a rate limit check.
type RateDecision struct {
	Allowed    bool
	RetryAfter time.Duration
}

// RateLimiter counts requests per token and minute across all replicas.
type RateLimiter interface {
	Allow(ctx context.Context, token domain.ID, perMinute int) (RateDecision, error)
}

// SpendReader returns the recorded spend of each key; missing keys are zero.
type SpendReader interface {
	Spent(ctx context.Context, keys []domain.SpendKey) (map[domain.SpendKey]domain.USD, error)
}

// ErrQueueFull is returned when a record cannot be stored soon.
var ErrQueueFull = errors.New("request log queue is full")

// Recorder stores request records in the background.
type Recorder interface {
	// Record queues the row and returns ErrQueueFull instead of blocking.
	Record(rec domain.RequestRecord) error
	// Accepting is false while the queue is full.
	Accepting() bool
}

// FlushObserver is told about records once they are committed. The budget
// ledger uses it to move their cost from "pending" to "recorded".
type FlushObserver interface {
	Flushed(records []domain.RequestRecord)
}

// ResponseCache stores exact-match responses.
type ResponseCache interface {
	// Get returns nil without an error on a miss.
	Get(ctx context.Context, key string) (*domain.CachedResponse, error)
	Put(ctx context.Context, key string, resp *domain.CachedResponse, ttl time.Duration) error
}

// ErrFileTaken is returned when a file already belongs to another project.
var ErrFileTaken = errors.New("file belongs to another project")

// FileOwners remembers which project uploaded a file. All projects share the
// provider account behind a connection, so the provider cannot tell them apart.
type FileOwners interface {
	// Claim makes the project the owner. Claiming an own file again succeeds.
	Claim(ctx context.Context, connection, project domain.ID, file string) error
	// Owned returns those of the files that belong to the project.
	Owned(ctx context.Context, connection, project domain.ID, files []string) (map[string]bool, error)
	// Release forgets a file of the project. An unknown file is not an error.
	Release(ctx context.Context, connection, project domain.ID, file string) error
}

// KeyOpener decrypts a connection's provider key.
type KeyOpener interface {
	Open(sealed string) (string, error)
}
