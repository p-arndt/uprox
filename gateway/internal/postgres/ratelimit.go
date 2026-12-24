package postgres

import (
	"context"
	"fmt"
	"log/slog"
	"math"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

// RateLimiter is a fixed one-minute window per token. A caller can burst up to
// twice the limit across a window boundary.
type RateLimiter struct {
	pool *pgxpool.Pool
	log  *slog.Logger
}

var _ gateway.RateLimiter = (*RateLimiter)(nil)

// NewRateLimiter returns a limiter shared by all replicas through the database.
func NewRateLimiter(pool *pgxpool.Pool, log *slog.Logger) *RateLimiter {
	return &RateLimiter{pool: pool, log: orDiscard(log)}
}

// Allow counts one request; refused requests are not counted. A limit of zero or
// less means unlimited. The caller decides what a database error means.
func (l *RateLimiter) Allow(ctx context.Context, token domain.ID, perMinute int) (gateway.RateDecision, error) {
	if perMinute <= 0 {
		return gateway.RateDecision{Allowed: true}, nil
	}
	// The window comes from the database clock, so replicas with skewed clocks
	// agree. No returned count means the window is full.
	var count *int
	var secondsLeft float64
	err := l.pool.QueryRow(ctx, `
		with hit as (
			insert into rate_limit_window (token_id, window_start, count)
			values ($1::uuid, date_trunc('minute', now()), 1)
			on conflict (token_id, window_start) do update
				set count = rate_limit_window.count + 1
				where rate_limit_window.count < $2::int
			returning count
		)
		select (select count from hit),
			extract(epoch from date_trunc('minute', now()) + interval '1 minute' - now())::float8`,
		string(token), min(perMinute, math.MaxInt32)).Scan(&count, &secondsLeft)
	if err != nil {
		return gateway.RateDecision{}, fmt.Errorf("rate limit: %w", err)
	}
	if count != nil {
		return gateway.RateDecision{Allowed: true}, nil
	}
	wait := time.Duration(max(1, math.Ceil(secondsLeft))) * time.Second
	return gateway.RateDecision{RetryAfter: wait}, nil
}

// Run deletes finished windows until ctx ends.
func (l *RateLimiter) Run(ctx context.Context) error {
	every(ctx, time.Minute, l.log, "rate limit cleanup", l.sweep)
	return nil
}

func (l *RateLimiter) sweep(ctx context.Context) error {
	_, err := l.pool.Exec(ctx, `delete from rate_limit_window where window_start < now() - interval '2 minutes'`)
	return err
}
