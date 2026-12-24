package postgres

import (
	"context"
	"log/slog"
	"math"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

const notifyChannel = "uprox_config"

// ConfigStoreOptions tunes a ConfigStore; zero values select the defaults.
type ConfigStoreOptions struct {
	// ReloadEvery bounds staleness when notifications are lost. Default 30s.
	ReloadEvery time.Duration
	// Debounce merges a burst of notifications into one reload. Default 100ms.
	Debounce time.Duration
	Logger   *slog.Logger
}

// ConfigStore keeps the configuration snapshot in memory and refreshes it.
type ConfigStore struct {
	pool        *pgxpool.Pool
	reloadEvery time.Duration
	debounce    time.Duration
	log         *slog.Logger
	current     atomic.Pointer[domain.Snapshot]
	// loadMu keeps an older read from being published over a newer one.
	loadMu sync.Mutex
}

var _ gateway.ConfigSource = (*ConfigStore)(nil)

// NewConfigStore returns a store that holds an empty snapshot until Load.
func NewConfigStore(pool *pgxpool.Pool, opts ConfigStoreOptions) *ConfigStore {
	s := &ConfigStore{pool: pool, reloadEvery: opts.ReloadEvery, debounce: opts.Debounce, log: orDiscard(opts.Logger)}
	if s.reloadEvery <= 0 {
		s.reloadEvery = 30 * time.Second
	}
	if s.debounce <= 0 {
		s.debounce = 100 * time.Millisecond
	}
	s.current.Store(&domain.Snapshot{})
	return s
}

// Snapshot returns the last good snapshot without blocking.
func (s *ConfigStore) Snapshot() *domain.Snapshot { return s.current.Load() }

// Age is the time since the current snapshot was read, or the maximum duration
// when nothing has been loaded.
func (s *ConfigStore) Age() time.Duration {
	at := s.current.Load().LoadedAt
	if at.IsZero() {
		return math.MaxInt64
	}
	return time.Since(at)
}

// Load reads and publishes a new snapshot. On failure the previous one stays.
func (s *ConfigStore) Load(ctx context.Context) error {
	s.loadMu.Lock()
	defer s.loadMu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	snap, err := loadSnapshot(ctx, s.pool)
	if err != nil {
		return err
	}
	s.current.Store(snap)
	return nil
}

// Run keeps the snapshot fresh until ctx ends.
func (s *ConfigStore) Run(ctx context.Context) error {
	changed := make(chan struct{}, 1)
	var wg sync.WaitGroup
	wg.Go(func() { s.listen(ctx, changed) })
	s.reload(ctx, changed)
	wg.Wait()
	return nil
}

func (s *ConfigStore) reload(ctx context.Context, changed <-chan struct{}) {
	ticker := time.NewTicker(s.reloadEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		case <-changed:
			// A fixed window rather than a sliding one, so constant writes
			// cannot postpone the reload forever.
			if !sleep(ctx, s.debounce) {
				return
			}
			select {
			case <-changed:
			default:
			}
		}
		if err := s.Load(ctx); err != nil && ctx.Err() == nil {
			s.log.ErrorContext(ctx, "config reload failed, keeping the last snapshot", "error", err, "age", s.Age())
		}
	}
}

// listen holds a dedicated connection, outside the pool, and reconnects it.
func (s *ConfigStore) listen(ctx context.Context, changed chan<- struct{}) {
	retry := newBackoff(100*time.Millisecond, s.reloadEvery)
	for ctx.Err() == nil {
		err := s.listenOnce(ctx, changed, retry.reset)
		if ctx.Err() != nil {
			return
		}
		s.log.WarnContext(ctx, "config listener disconnected", "error", err)
		if !retry.wait(ctx) {
			return
		}
	}
}

func (s *ConfigStore) listenOnce(ctx context.Context, changed chan<- struct{}, connected func()) error {
	conn, err := pgx.ConnectConfig(ctx, s.pool.Config().ConnConfig)
	if err != nil {
		return err
	}
	defer func() {
		closeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), time.Second)
		defer cancel()
		_ = conn.Close(closeCtx)
	}()
	if _, err := conn.Exec(ctx, "listen "+notifyChannel); err != nil {
		return err
	}
	connected()
	// Changes made while disconnected sent no notification we could see, so a
	// reload always follows a (re)connect.
	signal(changed)
	for {
		if err := s.awaitNotification(ctx, conn); err != nil {
			return err
		}
		signal(changed)
	}
}

// awaitNotification pings a quiet connection so that a silently dead one is
// noticed.
func (s *ConfigStore) awaitNotification(ctx context.Context, conn *pgx.Conn) error {
	for {
		waitCtx, cancel := context.WithTimeout(ctx, s.reloadEvery)
		_, err := conn.WaitForNotification(waitCtx)
		timedOut := waitCtx.Err() != nil && ctx.Err() == nil
		cancel()
		if err == nil {
			return nil
		}
		if !timedOut {
			return err
		}
		pingCtx, cancelPing := context.WithTimeout(ctx, 5*time.Second)
		err = conn.Ping(pingCtx)
		cancelPing()
		if err != nil {
			return err
		}
	}
}

func signal(ch chan<- struct{}) {
	select {
	case ch <- struct{}{}:
	default:
	}
}
