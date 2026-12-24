package postgres

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

// FileOwners stores which project a provider file belongs to.
type FileOwners struct {
	pool *pgxpool.Pool
}

var _ gateway.FileOwners = (*FileOwners)(nil)

// NewFileOwners returns the store on the pool.
func NewFileOwners(pool *pgxpool.Pool) *FileOwners { return &FileOwners{pool: pool} }

// Claim makes the project the owner of a file, or returns ErrFileTaken.
func (f *FileOwners) Claim(ctx context.Context, connection, project domain.ID, file string) error {
	// The update changes nothing. It makes a repeated claim count as a row, which
	// tells it apart from a file of another project.
	tag, err := f.pool.Exec(ctx, `
		insert into provider_file (connection_id, file_id, project_id)
		values ($1::uuid, $2, $3::uuid)
		on conflict (connection_id, file_id) do update set project_id = excluded.project_id
			where provider_file.project_id = excluded.project_id`,
		string(connection), file, string(project))
	if err != nil {
		return fmt.Errorf("claim file: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return gateway.ErrFileTaken
	}
	return nil
}

// Owned reads all files in one query.
func (f *FileOwners) Owned(ctx context.Context, connection, project domain.ID, files []string) (map[string]bool, error) {
	out := make(map[string]bool, len(files))
	if len(files) == 0 {
		return out, nil
	}
	rows, err := f.pool.Query(ctx, `
		select file_id from provider_file
		where connection_id = $1::uuid and project_id = $2::uuid and file_id = any($3::text[])`,
		string(connection), string(project), files)
	if err != nil {
		return nil, fmt.Errorf("read file owners: %w", err)
	}
	owned, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, fmt.Errorf("read file owners: %w", err)
	}
	for _, id := range owned {
		out[id] = true
	}
	return out, nil
}

// Release forgets a file of the project.
func (f *FileOwners) Release(ctx context.Context, connection, project domain.ID, file string) error {
	_, err := f.pool.Exec(ctx, `
		delete from provider_file
		where connection_id = $1::uuid and project_id = $2::uuid and file_id = $3`,
		string(connection), string(project), file)
	if err != nil {
		return fmt.Errorf("release file: %w", err)
	}
	return nil
}
