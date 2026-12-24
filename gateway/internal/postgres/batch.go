package postgres

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// writeBatch stores log rows, spend and token usage in one transaction. Every
// writer takes its locks in the same order, so that replicas cannot deadlock.
func writeBatch(ctx context.Context, pool *pgxpool.Pool, batch []entry) error {
	tx, err := pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin: %w", err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()

	if _, err := tx.CopyFrom(ctx, pgx.Identifier{"request_log"}, requestLogColumns,
		pgx.CopyFromSlice(len(batch), func(i int) ([]any, error) { return requestLogRow(batch[i]), nil }),
	); err != nil {
		return fmt.Errorf("insert request log: %w", err)
	}
	if err := addSpend(ctx, tx, spendDeltas(batch)); err != nil {
		return fmt.Errorf("add spend: %w", err)
	}
	if err := touchTokens(ctx, tx, lastUses(batch)); err != nil {
		return fmt.Errorf("touch tokens: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("%w: %w", errCommitUnknown, err)
	}
	return nil
}

type spendDelta struct {
	key    domain.SpendKey
	amount domain.USD
}

// spendDeltas sums the cost per pool and sorts the pools into lock order.
func spendDeltas(batch []entry) []spendDelta {
	sums := map[domain.SpendKey]domain.USD{}
	for i := range batch {
		rec := &batch[i].rec
		if rec.Cost == nil || *rec.Cost <= 0 {
			continue
		}
		for _, k := range rec.SpendKeys() {
			// A record without this level has no pool there to charge.
			if k.ID != "" {
				sums[k] = clampUSD(sums[k] + clampUSD(*rec.Cost))
			}
		}
	}
	out := make([]spendDelta, 0, len(sums))
	for _, k := range slices.SortedFunc(maps.Keys(sums), compareSpendKeys) {
		out = append(out, spendDelta{key: k, amount: sums[k]})
	}
	return out
}

func compareSpendKeys(a, b domain.SpendKey) int {
	return cmp.Or(
		cmp.Compare(a.Scope, b.Scope),
		cmp.Compare(a.ID, b.ID),
		cmp.Compare(a.Window, b.Window),
		a.Start.Compare(b.Start),
	)
}

func addSpend(ctx context.Context, tx pgx.Tx, deltas []spendDelta) error {
	if len(deltas) == 0 {
		return nil
	}
	var scopes, ids, windows, amounts []string
	var starts []time.Time
	for _, d := range deltas {
		scopes = append(scopes, string(d.key.Scope))
		ids = append(ids, clean(string(d.key.ID), maxShort))
		windows = append(windows, string(d.key.Window))
		starts = append(starts, d.key.Start)
		amounts = append(amounts, d.amount.String())
	}
	// The column has a maximum, and one sum beyond it would fail the whole batch.
	_, err := tx.Exec(ctx, `
		insert into spend_counter (scope_type, scope_id, budget_window, window_start, spent_usd)
		select * from unnest($1::text[], $2::text[], $3::text[], $4::timestamptz[], $5::text[]::numeric[])
		on conflict (scope_type, scope_id, budget_window, window_start)
		do update set spent_usd = least(spend_counter.spent_usd + excluded.spent_usd, $6::text::numeric)`,
		scopes, ids, windows, starts, amounts, maxUSD.String())
	return err
}

func lastUses(batch []entry) map[domain.ID]time.Time {
	out := map[domain.ID]time.Time{}
	for i := range batch {
		rec := &batch[i].rec
		if uuidValue(rec.TokenID).Valid && rec.CreatedAt.After(out[rec.TokenID]) {
			out[rec.TokenID] = rec.CreatedAt
		}
	}
	return out
}

func touchTokens(ctx context.Context, tx pgx.Tx, uses map[domain.ID]time.Time) error {
	if len(uses) == 0 {
		return nil
	}
	queued := &pgx.Batch{}
	for _, id := range slices.Sorted(maps.Keys(uses)) {
		// greatest ignores NULL and keeps a later use written by another replica.
		queued.Queue(`update token set last_used_at = greatest(last_used_at, $2::timestamptz) where id = $1::uuid`,
			string(id), uses[id])
	}
	return tx.SendBatch(ctx, queued).Close()
}
