package postgres

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

const (
	// dataErrorTolerance is how often a batch may fail on its contents before it
	// is split to find the offending row.
	dataErrorTolerance = 3
	writeTimeout       = 30 * time.Second
)

// errCommitUnknown marks a failed commit, after which the batch may or may not
// be stored.
var errCommitUnknown = errors.New("commit outcome unknown")

// flush writes one batch and retries until it is stored. Transient failures are
// retried without limit, because dropping a priced record would let a budget be
// overspent. Only a single row that the database rejects for its contents, or an
// aborted shutdown, loses records.
func (r *RequestRecorder) flush(ctx context.Context, batch []entry, tolerance int) {
	retry := newBackoff(100*time.Millisecond, 5*time.Second)
	uncertain := false
	for dataFailures := 0; ; {
		err := r.attempt(ctx, batch, uncertain)
		if err == nil {
			r.notify(batch)
			return
		}
		if ctx.Err() != nil {
			r.abandon(batch)
			return
		}
		uncertain = uncertain || errors.Is(err, errCommitUnknown)
		if isDataError(err) {
			if dataFailures++; dataFailures >= tolerance {
				r.split(ctx, batch, err)
				return
			}
		}
		r.log.WarnContext(ctx, "request log flush failed, retrying", "records", len(batch), "error", describe(err))
		if !retry.wait(ctx) {
			r.abandon(batch)
			return
		}
	}
}

func (r *RequestRecorder) attempt(ctx context.Context, batch []entry, uncertain bool) error {
	ctx, cancel := context.WithTimeout(ctx, writeTimeout)
	defer cancel()
	if uncertain {
		// The batch commits atomically, so one stored row means all of them are;
		// writing again would double the spend counters.
		var stored bool
		err := r.pool.QueryRow(ctx, `select exists(select 1 from request_log where id = $1::uuid)`,
			batch[0].id.String()).Scan(&stored)
		if err != nil {
			return fmt.Errorf("check earlier commit: %w", err)
		}
		if stored {
			return nil
		}
	}
	return writeBatch(ctx, r.pool, batch)
}

func (r *RequestRecorder) split(ctx context.Context, batch []entry, cause error) {
	if len(batch) == 1 {
		rec := &batch[0].rec
		r.dropped.Add(1)
		r.log.ErrorContext(ctx, "dropping a request record the database rejects",
			"request_id", clean(rec.RequestID, maxShort), "priced", rec.Cost != nil, "error", describe(cause))
		return
	}
	half := len(batch) / 2
	r.flush(ctx, batch[:half], 1)
	r.flush(ctx, batch[half:], 1)
}

func (r *RequestRecorder) abandon(batch []entry) {
	r.dropped.Add(int64(len(batch)))
	r.log.Error("abandoning request records at shutdown", "records", len(batch))
}

func (r *RequestRecorder) notify(batch []entry) {
	if len(r.observers) == 0 {
		return
	}
	records := make([]domain.RequestRecord, len(batch))
	for i := range batch {
		records[i] = batch[i].rec
	}
	for _, o := range r.observers {
		o.Flushed(records)
	}
}

func isDataError(err error) bool {
	pgErr, ok := errors.AsType[*pgconn.PgError](err)
	return ok && (strings.HasPrefix(pgErr.Code, "22") || strings.HasPrefix(pgErr.Code, "23"))
}

// describe leaves out server messages, which can quote row values.
func describe(err error) string {
	if pgErr, ok := errors.AsType[*pgconn.PgError](err); ok {
		return fmt.Sprintf("sqlstate %s table %q column %q constraint %q",
			pgErr.Code, pgErr.TableName, pgErr.ColumnName, pgErr.ConstraintName)
	}
	return err.Error()
}
