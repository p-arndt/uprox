package postgres

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

type observer struct {
	mu      sync.Mutex
	records []domain.RequestRecord
}

func (o *observer) Flushed(records []domain.RequestRecord) {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.records = append(o.records, records...)
}

func (o *observer) count() int {
	o.mu.Lock()
	defer o.mu.Unlock()
	return len(o.records)
}

func record(cost float64) domain.RequestRecord {
	usd := domain.USDFromFloat(cost)
	return domain.RequestRecord{
		RequestID: "req", CreatedAt: time.Date(2026, 3, 5, 12, 0, 0, 0, time.UTC),
		Endpoint: domain.EndpointGenerate, Route: "/v1/responses",
		TeamID: teamID, ProjectID: projectID, TokenID: tokenID, Environment: "production",
		Status: domain.StatusOK, StatusCode: 200, Cost: &usd, Latency: time.Second,
	}
}

func closeRecorder(t *testing.T, r *RequestRecorder) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := r.Close(ctx); err != nil {
		t.Fatal(err)
	}
}

func tokenSpend(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	return query[string](t, pool, `select coalesce(sum(spent_usd), 0)::text from spend_counter
		where scope_type = 'token' and budget_window = 'day'`)
}

func TestRecorderWritesBatch(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	seen := &observer{}
	r := NewRequestRecorder(pool, RecorderOptions{BatchSize: 3, Observers: []gateway.FlushObserver{seen}})

	dirty := record(0.25)
	input := int64(1) << 40
	dirty.Usage.Input = &input
	dirty.Model = "m\x00" + string([]byte{0xff}) + strings.Repeat("é", 1000)
	later := record(0.5)
	later.CreatedAt = later.CreatedAt.Add(time.Minute)
	for _, rec := range []domain.RequestRecord{dirty, later, record(0.000000001), record(0)} {
		if err := r.Record(rec); err != nil {
			t.Fatal(err)
		}
	}
	closeRecorder(t, r)

	if n := query[int](t, pool, "select count(*) from request_log"); n != 4 || seen.count() != 4 || r.Dropped() != 0 {
		t.Fatalf("rows=%d observed=%d dropped=%d", n, seen.count(), r.Dropped())
	}
	if n := query[int](t, pool, "select count(*) from spend_counter where spent_usd = 0.750000001"); n != 8 {
		t.Errorf("want 4 scopes x 2 windows with the summed cost, got %d", n)
	}
	if !query[bool](t, pool, "select last_used_at = $1 from token", later.CreatedAt) {
		t.Error("last_used_at is not the latest use")
	}
	if n := query[int](t, pool, "select max(input_tokens) from request_log"); n != 1<<31-1 {
		t.Errorf("token count not clamped: %d", n)
	}
	model := query[string](t, pool, "select model from request_log where model is not null")
	if !utf8.ValidString(model) || len(model) > maxText || !strings.HasPrefix(model, "m?é") {
		t.Errorf("model not cleaned: %q", model)
	}
	if err := r.Record(record(1)); !errors.Is(err, gateway.ErrQueueFull) || r.Accepting() {
		t.Errorf("a closed recorder must refuse: %v", err)
	}
}

func TestSpendStopsAtTheColumnMaximum(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	for range 2 {
		r := NewRequestRecorder(pool, RecorderOptions{})
		huge := record(0)
		huge.Cost = new(domain.USD(1<<63 - 1))
		if err := r.Record(huge); err != nil {
			t.Fatal(err)
		}
		closeRecorder(t, r)
		if got := tokenSpend(t, pool); got != "999999999.999999999" || r.Dropped() != 0 {
			t.Errorf("spend = %s, dropped = %d", got, r.Dropped())
		}
	}
}

func TestRecorderIsolatesBadRow(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	seen := &observer{}
	r := NewRequestRecorder(pool, RecorderOptions{Observers: []gateway.FlushObserver{seen}})
	for i := range 9 {
		rec := record(1)
		if i == 4 {
			rec.TeamID = "not-a-uuid"
		}
		if err := r.Record(rec); err != nil {
			t.Fatal(err)
		}
	}
	closeRecorder(t, r)
	if n := query[int](t, pool, "select count(*) from request_log"); n != 8 || seen.count() != 8 || r.Dropped() != 1 {
		t.Fatalf("rows=%d observed=%d dropped=%d", n, seen.count(), r.Dropped())
	}
	if got := tokenSpend(t, pool); got != "8.000000000" {
		t.Errorf("spend = %s", got)
	}
}

func TestRecorderRetriesAndBoundsQueue(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	exec(t, pool, "alter table spend_counter rename to spend_counter_gone")
	r := NewRequestRecorder(pool, RecorderOptions{QueueSize: 2, BatchSize: 1, FlushInterval: 10 * time.Millisecond})
	if err := r.Record(record(1)); err != nil {
		t.Fatal(err)
	}
	// With the writer stuck on the first record, the queue has to fill up.
	eventually(t, "the writer to take the record", func() bool { return len(r.queue) == 0 })
	for range 2 {
		if err := r.Record(record(1)); err != nil {
			t.Fatal(err)
		}
	}
	if err := r.Record(record(1)); !errors.Is(err, gateway.ErrQueueFull) || r.Accepting() {
		t.Fatalf("want a full queue, got %v", err)
	}
	exec(t, pool, "alter table spend_counter_gone rename to spend_counter")
	closeRecorder(t, r)
	if n := query[int](t, pool, "select count(*) from request_log"); n != 3 || tokenSpend(t, pool) != "3.000000000" {
		t.Fatalf("rows=%d spend=%s", n, tokenSpend(t, pool))
	}
}

func TestRecorderCloseDeadline(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	exec(t, pool, "alter table request_log rename to request_log_gone")
	r := NewRequestRecorder(pool, RecorderOptions{})
	for range 3 {
		if err := r.Record(record(1)); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if err := r.Close(ctx); !errors.Is(err, context.DeadlineExceeded) || r.Dropped() != 3 {
		t.Fatalf("err=%v dropped=%d", err, r.Dropped())
	}
}

func TestRecorderDoesNotRepeatAStoredBatch(t *testing.T) {
	t.Parallel()
	pool := migratedDB(t)
	seedToken(t, pool)
	r := NewRequestRecorder(pool, RecorderOptions{})
	defer closeRecorder(t, r)
	batch := []entry{{id: uuid.NewV7(), rec: record(1)}}
	// The second attempt stands for a retry after a commit whose answer got lost.
	for _, uncertain := range []bool{false, true} {
		if err := r.attempt(context.Background(), batch, uncertain); err != nil {
			t.Fatal(err)
		}
	}
	if got := tokenSpend(t, pool); got != "1.000000000" {
		t.Errorf("spend = %s", got)
	}
}

func FuzzClean(f *testing.F) {
	f.Add("héllo\x00", 3)
	f.Add(string([]byte{0xff, 0xfe, 0x00, 0xc3}), 1)
	f.Add(strings.Repeat("\U0001F600", 10), 6)
	f.Fuzz(func(t *testing.T, s string, limit int) {
		if limit < 0 || limit > 1<<16 {
			return
		}
		got := clean(s, limit)
		if len(got) > limit || !utf8.ValidString(got) || strings.ContainsRune(got, 0) {
			t.Fatalf("clean(%q, %d) = %q", s, limit, got)
		}
	})
}
