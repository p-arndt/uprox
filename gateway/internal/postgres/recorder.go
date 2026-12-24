package postgres

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

// RecorderOptions tunes a RequestRecorder; zero values select the defaults.
type RecorderOptions struct {
	// QueueSize is the number of records waiting for the writer. Default 10000.
	QueueSize int
	// FlushInterval is the longest a record waits for its batch. Default 250ms.
	FlushInterval time.Duration
	// BatchSize flushes early when reached. Default 500.
	BatchSize int
	// Observers are told about every committed batch, on the writer goroutine.
	Observers []gateway.FlushObserver
	Logger    *slog.Logger
}

// RequestRecorder writes request rows and spend counters in the background.
type RequestRecorder struct {
	pool      *pgxpool.Pool
	queue     chan entry
	interval  time.Duration
	batchSize int
	observers []gateway.FlushObserver
	log       *slog.Logger
	dropped   atomic.Int64

	// mu makes "not closed" and "enqueue" one step, so that nothing enters the
	// queue after the writer has drained it.
	mu     sync.RWMutex
	closed bool
	stop   chan struct{}
	done   chan struct{}
	abort  context.CancelFunc
}

var _ gateway.Recorder = (*RequestRecorder)(nil)

// entry carries a row id fixed at queue time, which lets a retry find out
// whether an earlier commit went through.
type entry struct {
	id  uuid.UUID
	rec domain.RequestRecord
}

// NewRequestRecorder starts the writer; Close stops it.
func NewRequestRecorder(pool *pgxpool.Pool, opts RecorderOptions) *RequestRecorder {
	if opts.QueueSize <= 0 {
		opts.QueueSize = 10_000
	}
	if opts.FlushInterval <= 0 {
		opts.FlushInterval = 250 * time.Millisecond
	}
	if opts.BatchSize <= 0 {
		opts.BatchSize = 500
	}
	ctx, abort := context.WithCancel(context.Background())
	r := &RequestRecorder{
		pool:      pool,
		queue:     make(chan entry, opts.QueueSize),
		interval:  opts.FlushInterval,
		batchSize: opts.BatchSize,
		observers: opts.Observers,
		log:       orDiscard(opts.Logger),
		stop:      make(chan struct{}),
		done:      make(chan struct{}),
		abort:     abort,
	}
	go r.run(ctx)
	return r
}

// Record queues the row without blocking.
func (r *RequestRecorder) Record(rec domain.RequestRecord) error {
	if rec.CreatedAt.IsZero() {
		rec.CreatedAt = time.Now()
	}
	r.mu.RLock()
	defer r.mu.RUnlock()
	if !r.closed {
		select {
		case r.queue <- entry{id: uuid.NewV7(), rec: rec}:
			return nil
		default:
		}
	}
	r.dropped.Add(1)
	return gateway.ErrQueueFull
}

// Accepting is false while the queue is full or the recorder is closed.
func (r *RequestRecorder) Accepting() bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return !r.closed && len(r.queue) < cap(r.queue)
}

// Dropped counts the records that never reached the database.
func (r *RequestRecorder) Dropped() int64 { return r.dropped.Load() }

// Close stops intake and writes everything queued. When ctx ends first, the
// remaining records are counted as dropped and an error is returned.
func (r *RequestRecorder) Close(ctx context.Context) error {
	r.mu.Lock()
	if !r.closed {
		r.closed = true
		close(r.stop)
	}
	r.mu.Unlock()
	select {
	case <-r.done:
		return nil
	case <-ctx.Done():
		r.abort()
		<-r.done
		return fmt.Errorf("flush request log (%d records dropped): %w", r.Dropped(), ctx.Err())
	}
}

func (r *RequestRecorder) run(ctx context.Context) {
	defer close(r.done)
	defer r.abort()
	ticker := time.NewTicker(r.interval)
	defer ticker.Stop()
	var batch []entry
	flush := func() {
		if len(batch) > 0 {
			r.flush(ctx, batch, dataErrorTolerance)
			batch = nil
		}
	}
	add := func(e entry) {
		if batch = append(batch, e); len(batch) >= r.batchSize {
			flush()
		}
	}
	for {
		select {
		case e := <-r.queue:
			add(e)
		case <-ticker.C:
			flush()
		case <-r.stop:
			for len(r.queue) > 0 {
				add(<-r.queue)
			}
			flush()
			return
		}
	}
}
