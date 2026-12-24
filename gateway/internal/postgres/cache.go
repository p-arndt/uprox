package postgres

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

const maxCachedBody = 1 << 20

// ResponseCache stores exact-match responses in the database. It keeps input and
// output token counts only; the table has no columns for cache tokens.
type ResponseCache struct {
	pool *pgxpool.Pool
	log  *slog.Logger
}

var _ gateway.ResponseCache = (*ResponseCache)(nil)

// NewResponseCache returns a cache on the pool.
func NewResponseCache(pool *pgxpool.Pool, log *slog.Logger) *ResponseCache {
	return &ResponseCache{pool: pool, log: orDiscard(log)}
}

// Get returns nil without an error on a miss.
func (c *ResponseCache) Get(ctx context.Context, key string) (*domain.CachedResponse, error) {
	var out domain.CachedResponse
	var body string
	var cost *string
	err := c.pool.QueryRow(ctx, `
		select status_code, content_type, response, cost_usd::text, input_tokens, output_tokens
		from response_cache where cache_key = $1 and expires_at > now()`, key).
		Scan(&out.StatusCode, &out.ContentType, &body, &cost, &out.Usage.Input, &out.Usage.Output)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read response cache: %w", err)
	}
	if out.Cost, err = optionalUSD(cost); err != nil {
		return nil, fmt.Errorf("read response cache: %w", err)
	}
	out.Body = []byte(body)
	return &out, nil
}

// Put stores a response for ttl. A body over 1 MiB, or one that a text column
// cannot hold unchanged, is silently left uncached.
func (c *ResponseCache) Put(ctx context.Context, key string, resp *domain.CachedResponse, ttl time.Duration) error {
	if resp == nil || ttl <= 0 || len(resp.Body) > maxCachedBody ||
		!utf8.Valid(resp.Body) || bytes.IndexByte(resp.Body, 0) >= 0 {
		return nil
	}
	_, err := c.pool.Exec(ctx, `
		insert into response_cache
			(cache_key, status_code, content_type, response, cost_usd, input_tokens, output_tokens, expires_at)
		values ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(secs => $8))
		on conflict (cache_key) do update set
			status_code = excluded.status_code, content_type = excluded.content_type,
			response = excluded.response, cost_usd = excluded.cost_usd,
			input_tokens = excluded.input_tokens, output_tokens = excluded.output_tokens,
			created_at = now(), expires_at = excluded.expires_at`,
		key, resp.StatusCode, clean(resp.ContentType, maxShort), string(resp.Body), numeric(resp.Cost),
		count(resp.Usage.Input), count(resp.Usage.Output), ttl.Seconds())
	if err != nil {
		return fmt.Errorf("write response cache: %w", err)
	}
	return nil
}

// Run deletes expired entries until ctx ends.
func (c *ResponseCache) Run(ctx context.Context) error {
	every(ctx, time.Minute, c.log, "response cache cleanup", c.sweep)
	return nil
}

func (c *ResponseCache) sweep(ctx context.Context) error {
	_, err := c.pool.Exec(ctx, `delete from response_cache where expires_at <= now()`)
	return err
}
