package postgres

import (
	"context"
	"errors"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

func TestFileOwners(t *testing.T) {
	t.Parallel()
	const (
		first  = domain.ID("00000000-0000-0000-0000-0000000000c1")
		second = domain.ID("00000000-0000-0000-0000-0000000000c2")
		other  = domain.ID("00000000-0000-0000-0000-0000000000a2")
	)
	pool := migratedDB(t)
	seedToken(t, pool)
	exec(t, pool, "insert into project (id, team_id, name, slug) values ($1, $2, 'Other', 'other')", other, teamID)
	exec(t, pool, `insert into provider_connection (id, slug, provider, label, encrypted_key)
		values ($1, 'one', 'openai', 'l', 'k'), ($2, 'two', 'openai', 'l', 'k')`, first, second)
	owners := NewFileOwners(pool)
	ctx := context.Background()
	owns := func(connection, project domain.ID, file string) bool {
		t.Helper()
		got, err := owners.Owned(ctx, connection, project, []string{"unknown", file})
		if err != nil {
			t.Fatal(err)
		}
		if got["unknown"] {
			t.Error("an unknown file has an owner")
		}
		return got[file]
	}

	for range 2 {
		if err := owners.Claim(ctx, first, projectID, "file-1"); err != nil {
			t.Fatal(err)
		}
	}
	if err := owners.Claim(ctx, first, other, "file-1"); !errors.Is(err, gateway.ErrFileTaken) {
		t.Errorf("a second project claimed the file: %v", err)
	}
	if !owns(first, projectID, "file-1") || owns(first, other, "file-1") || owns(second, projectID, "file-1") {
		t.Error("ownership is not bound to one project on one connection")
	}
	if err := owners.Release(ctx, first, other, "file-1"); err != nil || !owns(first, projectID, "file-1") {
		t.Errorf("another project released the file: %v", err)
	}
	if err := owners.Release(ctx, first, projectID, "file-1"); err != nil || owns(first, projectID, "file-1") {
		t.Errorf("the file is still owned: %v", err)
	}
	if err := owners.Claim(ctx, first, "00000000-0000-0000-0000-00000000dead", "file-2"); err == nil {
		t.Error("a project that does not exist claimed a file")
	}
}
