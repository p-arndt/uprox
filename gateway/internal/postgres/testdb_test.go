package postgres

import (
	"context"
	"crypto/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// emptyDB creates a randomly named database and drops it when the test ends.
func emptyDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("UPROX_TEST_DSN")
	if dsn == "" {
		t.Skip("UPROX_TEST_DSN is not set")
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	name := "uprox_pg_" + strings.ToLower(rand.Text())
	if _, err := admin.Exec(ctx, "create database "+name); err != nil {
		t.Fatal(err)
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.Database = name
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		if _, err := admin.Exec(ctx, "drop database "+name+" with (force)"); err != nil {
			t.Error(err)
		}
		_ = admin.Close(ctx)
	})
	return pool
}

func migratedDB(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool := emptyDB(t)
	migrations, err := filepath.Glob("../../../drizzle/*.sql") // sorted by name
	if err != nil || len(migrations) == 0 {
		t.Fatalf("no migrations found: %v", err)
	}
	for _, path := range migrations {
		sql, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for statement := range strings.SplitSeq(string(sql), "--> statement-breakpoint") {
			exec(t, pool, statement)
		}
	}
	return pool
}

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("%v\n%s", err, sql)
	}
}

func query[T any](t *testing.T, pool *pgxpool.Pool, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatalf("%v\n%s", err, sql)
	}
	return v
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for deadline := time.Now().Add(10 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
	}
}

const (
	teamID    = "00000000-0000-0000-0000-000000000001"
	projectID = "00000000-0000-0000-0000-000000000002"
	tokenID   = "00000000-0000-0000-0000-000000000003"
)

func seedToken(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	exec(t, pool, "insert into team (id, name, slug) values ($1, 'Default', 'default')", teamID)
	exec(t, pool, "insert into project (id, team_id, name, slug) values ($1, $2, 'Default', 'default')", projectID, teamID)
	exec(t, pool, `insert into token (id, project_id, name, display, hashed_token) values ($1, $2, 'ci', 'up-…', 'hash-ci')`,
		tokenID, projectID)
}
