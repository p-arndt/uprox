package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

// SpendReader reads the spend counters.
type SpendReader struct {
	pool *pgxpool.Pool
}

var _ gateway.SpendReader = (*SpendReader)(nil)

// NewSpendReader returns a reader on the pool.
func NewSpendReader(pool *pgxpool.Pool) *SpendReader { return &SpendReader{pool: pool} }

// Spent reads all keys in one query. Keys without a counter are absent from the
// result, which reads as zero.
func (s *SpendReader) Spent(ctx context.Context, keys []domain.SpendKey) (map[domain.SpendKey]domain.USD, error) {
	out := make(map[domain.SpendKey]domain.USD, len(keys))
	if len(keys) == 0 {
		return out, nil
	}
	scopes, ids, windows := make([]string, len(keys)), make([]string, len(keys)), make([]string, len(keys))
	starts := make([]time.Time, len(keys))
	for i, k := range keys {
		scopes[i], ids[i], windows[i], starts[i] = string(k.Scope), string(k.ID), string(k.Window), k.Start
	}
	// The ordinal hands back the caller's own key, so that map lookups do not
	// depend on how a timestamp survives the round trip.
	rows, err := s.pool.Query(ctx, `
		select k.ord, c.spent_usd::text
		from unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[])
			with ordinality as k(scope_type, scope_id, budget_window, window_start, ord)
		join spend_counter c using (scope_type, scope_id, budget_window, window_start)`,
		scopes, ids, windows, starts)
	if err != nil {
		return nil, fmt.Errorf("read spend: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var ord int
		var spent string
		if err := rows.Scan(&ord, &spent); err != nil {
			return nil, fmt.Errorf("read spend: %w", err)
		}
		v, err := domain.ParseUSD(spent)
		if err != nil {
			return nil, fmt.Errorf("read spend: %w", err)
		}
		if ord >= 1 && ord <= len(keys) {
			out[keys[ord-1]] = v
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read spend: %w", err)
	}
	return out, nil
}
