package main

import (
	"context"
	"encoding/base64"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/p-arndt/uprox/gateway/internal/budget"
	"github.com/p-arndt/uprox/gateway/internal/buildinfo"
	"github.com/p-arndt/uprox/gateway/internal/catalog"
	"github.com/p-arndt/uprox/gateway/internal/config"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
	"github.com/p-arndt/uprox/gateway/internal/httpapi"
	"github.com/p-arndt/uprox/gateway/internal/postgres"
	"github.com/p-arndt/uprox/gateway/internal/secretbox"
	"github.com/p-arndt/uprox/gateway/internal/upstream"
)

// flushTimeout is what remains for the accounting after the streams have
// drained. Together with SHUTDOWN_DELAY and SHUTDOWN_TIMEOUT it must stay below
// the container's stop grace period.
const flushTimeout = 8 * time.Second

// app is the wired process.
type app struct {
	log          *slog.Logger
	drainDelay   time.Duration
	drainTimeout time.Duration

	pool     *pgxpool.Pool
	recorder *postgres.RequestRecorder
	service  *gateway.Service
	public   *httpapi.Public
	servers  []*listener // the public one first
	workers  []worker
}

// listener is a server with the socket it is bound to.
type listener struct {
	server *http.Server
	socket net.Listener
}

// worker runs until its context ends.
type worker struct {
	name string
	run  func(ctx context.Context) error
}

func build(ctx context.Context, cfg config.Config, log *slog.Logger) (*app, error) {
	box, err := secretbox.New(base64.StdEncoding.EncodeToString(cfg.EncryptionKey))
	if err != nil {
		return nil, fmt.Errorf("encryption key: %w", err)
	}
	pool, err := postgres.NewPool(ctx, postgres.PoolConfig(cfg.Postgres))
	if err != nil {
		return nil, err
	}
	store, err := loadConfiguration(ctx, cfg, pool, log)
	if err != nil {
		pool.Close()
		return nil, err
	}

	client := upstream.New(upstream.Options{
		BlockPrivate: cfg.BlockPrivateUpstreams,
		UserAgent:    "uprox/" + buildinfo.Version,
	})
	models := catalog.New(store, client, box, log)
	spend := postgres.NewSpendReader(pool)
	ledger := budget.NewLedger(spend, time.Now)
	limiter := postgres.NewRateLimiter(pool, log)
	cache := postgres.NewResponseCache(pool, log)
	monitor := gateway.NewSnapshotMonitor(store, log)
	counters := metrics.New()
	counters.WatchSnapshot(monitor.Age)
	//nolint:contextcheck // the writer must outlive ctx to flush at shutdown; Close ends it
	recorder := postgres.NewRequestRecorder(pool, postgres.RecorderOptions{
		Observers: []gateway.FlushObserver{ledger}, Logger: log,
	})
	service := gateway.New(gateway.Deps{
		Config: store, Catalog: models, Limiter: limiter, Recorder: recorder, Budgets: ledger,
		Cache: cache, Keys: box, FileOwners: postgres.NewFileOwners(pool), Upstream: client,
		Metrics: counters, Log: log,
	})
	public := httpapi.NewPublic(httpapi.PublicOptions{
		Service: service, Config: store, Log: log,
		MaxBodyBytes: cfg.MaxBodyBytes, MaxJSONBytes: cfg.MaxJSONBytes, TrustedProxies: cfg.TrustedProxies,
	})
	internal := httpapi.NewInternal(httpapi.InternalOptions{
		Inspector: &gateway.Inspector{
			Config: store, Reload: store, Spend: spend, Catalog: models, Lister: models, Log: log,
		},
		Metrics: counters, Secret: cfg.InternalSecret, Log: log,
	})

	a := &app{
		log: log, drainDelay: cfg.ShutdownDelay, drainTimeout: cfg.ShutdownTimeout,
		pool: pool, recorder: recorder, service: service, public: public,
		workers: []worker{
			{"configuration", store.Run},
			{"configuration monitor", monitor.Run},
			{"model catalog", models.Run},
			{"rate limit cleanup", limiter.Run},
			{"response cache cleanup", cache.Run},
		},
	}
	if err := a.listen(ctx, cfg.ListenAddr, public); err != nil {
		return nil, a.abandon(ctx, err)
	}
	if err := a.listen(ctx, cfg.InternalAddr, internal); err != nil {
		return nil, a.abandon(ctx, err)
	}
	return a, nil
}

// loadConfiguration waits for the console's migrations and reads the first
// snapshot, so that no request meets an empty configuration.
func loadConfiguration(ctx context.Context, cfg config.Config, pool *pgxpool.Pool, log *slog.Logger) (*postgres.ConfigStore, error) {
	if err := postgres.WaitForSchema(ctx, pool, cfg.SchemaWaitTimeout, log); err != nil {
		return nil, err
	}
	store := postgres.NewConfigStore(pool, postgres.ConfigStoreOptions{Logger: log})
	if err := store.Load(ctx); err != nil {
		return nil, fmt.Errorf("load configuration: %w", err)
	}
	return store, nil
}

func (a *app) listen(ctx context.Context, addr string, handler http.Handler) error {
	var lc net.ListenConfig
	socket, err := lc.Listen(ctx, "tcp", addr)
	if err != nil {
		return fmt.Errorf("listen: %w", err)
	}
	a.servers = append(a.servers, &listener{server: httpapi.NewServer(handler, a.log), socket: socket})
	return nil
}

// abandon releases what build has opened so far and returns the cause.
func (a *app) abandon(ctx context.Context, cause error) error {
	for _, l := range a.servers {
		_ = l.socket.Close()
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), flushTimeout)
	defer cancel()
	_ = a.recorder.Close(ctx)
	a.pool.Close()
	return cause
}
