package postgres

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// loadSnapshot reads every configuration table from one database snapshot, so
// that a token never refers to a project the same view does not have.
func loadSnapshot(ctx context.Context, pool *pgxpool.Pool) (*domain.Snapshot, error) {
	tx, err := pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, fmt.Errorf("load config: %w", err)
	}
	defer func() { _ = tx.Rollback(context.WithoutCancel(ctx)) }()

	snap := &domain.Snapshot{
		Teams:        map[domain.ID]*domain.Team{},
		Projects:     map[domain.ID]*domain.Project{},
		TokensByHash: map[string]*domain.Token{},
		Aliases:      map[string]domain.Alias{},
		Prices:       map[string]domain.Price{},
		LoadedAt:     time.Now(),
	}
	// The order matters: projects are filtered by teams and tokens by projects.
	for _, step := range []struct {
		name string
		load func(context.Context, pgx.Tx, *domain.Snapshot) error
	}{
		{"settings", loadOrganization},
		{"teams", loadTeams},
		{"projects", loadProjects},
		{"tokens", loadTokens},
		{"connections", loadConnections},
		{"aliases", loadAliases},
		{"prices", loadPrices},
	} {
		if err := step.load(ctx, tx, snap); err != nil {
			return nil, fmt.Errorf("load %s: %w", step.name, err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, fmt.Errorf("load config: %w", err)
	}
	return snap, nil
}

// forEach runs a query and calls scan once per row.
func forEach(ctx context.Context, tx pgx.Tx, sql string, scan func(pgx.CollectableRow) error) error {
	rows, err := tx.Query(ctx, sql)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := scan(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}

func loadConnections(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	const query = `select id::text, slug, provider, coalesce(base_url, ''), priority, native_responses,
		encrypted_key, created_at from provider_connection order by priority desc, created_at, id`
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		c := &domain.Connection{}
		if err := row.Scan(&c.ID, &c.Slug, &c.Provider, &c.BaseURL, &c.Priority, &c.NativeResponses,
			&c.EncryptedKey, &c.CreatedAt); err != nil {
			return err
		}
		snap.Connections = append(snap.Connections, c)
		return nil
	})
}

func loadAliases(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	return forEach(ctx, tx, `select name, targets from model_alias`, func(row pgx.CollectableRow) error {
		var a domain.Alias
		if err := row.Scan(&a.Name, &a.Targets); err != nil {
			return err
		}
		snap.Aliases[a.Name] = a
		return nil
	})
}

// loadPrices reads default rows first so that custom rows overwrite them.
func loadPrices(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	const query = `select model, input_per_mtok::float8, output_per_mtok::float8,
		cache_read_per_mtok::float8, cache_write_per_mtok::float8,
		long_input_per_mtok::float8, long_output_per_mtok::float8,
		long_cache_read_per_mtok::float8, long_cache_write_per_mtok::float8,
		coalesce(long_min_prompt_tokens, 0), coalesce(max_output_tokens, 0)
		from model_price order by is_default desc, model`
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		var model string
		var p domain.Price
		if err := row.Scan(&model, &p.Input, &p.Output, &p.CacheRead, &p.CacheWrite,
			&p.LongInput, &p.LongOutput, &p.LongCacheRead, &p.LongCacheWrite,
			&p.LongMinPromptTokens, &p.MaxOutputTokens); err != nil {
			return err
		}
		snap.Prices[strings.ToLower(model)] = p
		return nil
	})
}
