package postgres

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

var requiredTables = []string{
	"settings", "team", "project", "token", "provider_connection", "model_alias", "model_price",
	"request_log", "spend_counter", "rate_limit_window", "response_cache", "provider_file",
}

// WaitForSchema blocks until the database is reachable and the console has
// migrated it, retrying with backoff for at most timeout.
func WaitForSchema(ctx context.Context, pool *pgxpool.Pool, timeout time.Duration, log *slog.Logger) error {
	log = orDiscard(log)
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	retry := newBackoff(200*time.Millisecond, 5*time.Second)
	reason := "the database did not answer"
	for {
		missing, err := missingTables(ctx, pool)
		switch {
		case err == nil && len(missing) == 0:
			return nil
		case err == nil:
			reason = "missing tables: " + strings.Join(missing, ", ")
		case ctx.Err() == nil:
			reason = err.Error()
		}
		log.InfoContext(ctx, "waiting for the database schema", "reason", reason)
		if !retry.wait(ctx) {
			return fmt.Errorf("database not ready after %s (%s); start the console so that it runs the migrations: %w",
				timeout, reason, ctx.Err())
		}
	}
}

func missingTables(ctx context.Context, pool *pgxpool.Pool) ([]string, error) {
	rows, err := pool.Query(ctx,
		`select name from unnest($1::text[]) as name where to_regclass(quote_ident(name)) is null`, requiredTables)
	if err != nil {
		return nil, fmt.Errorf("check schema: %w", err)
	}
	defer rows.Close()
	var missing []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("check schema: %w", err)
		}
		missing = append(missing, name)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("check schema: %w", err)
	}
	return missing, nil
}
