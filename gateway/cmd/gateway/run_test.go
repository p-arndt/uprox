package main

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/httpapi"
	"github.com/p-arndt/uprox/gateway/internal/postgres"
)

type freshConfig struct{}

func (freshConfig) Snapshot() *domain.Snapshot { return &domain.Snapshot{LoadedAt: time.Now()} }

// newTestApp has everything but a reachable database, which the pool only
// notices when it is used.
func newTestApp(t *testing.T, handler http.Handler, workers ...worker) *app {
	t.Helper()
	pool, err := postgres.NewPool(t.Context(), postgres.PoolConfig{Host: "127.0.0.1", Port: 1, User: "u", Password: "p", Database: "d"})
	if err != nil {
		t.Fatal(err)
	}
	log := slog.New(slog.DiscardHandler)
	service := gateway.New(gateway.Deps{})
	public := httpapi.NewPublic(httpapi.PublicOptions{Service: service, Config: freshConfig{}, Log: log})
	a := &app{
		log: log, drainTimeout: 5 * time.Second, pool: pool, service: service, public: public, workers: workers,
		recorder: postgres.NewRequestRecorder(pool, postgres.RecorderOptions{}),
	}
	if handler == nil {
		handler = public
	}
	if err := a.listen(t.Context(), "127.0.0.1:0", handler); err != nil {
		t.Fatal(err)
	}
	return a
}

func TestShutdownLetsStreamsFinish(t *testing.T) {
	t.Parallel()
	started, release := make(chan struct{}), make(chan struct{})
	workerStopped := make(chan struct{})
	a := newTestApp(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_ = http.NewResponseController(w).Flush()
		close(started)
		<-release
		_, _ = io.WriteString(w, "end")
	}), worker{"w", func(ctx context.Context) error {
		<-ctx.Done()
		close(workerStopped)
		return nil
	}})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- a.run(ctx) }()

	body := make(chan string, 1)
	go func() {
		resp, err := http.Get("http://" + a.servers[0].socket.Addr().String())
		if err != nil {
			body <- err.Error()
			return
		}
		defer resp.Body.Close()
		out, _ := io.ReadAll(resp.Body)
		body <- string(out)
	}()
	<-started
	cancel()
	select {
	case <-workerStopped:
		t.Error("a worker stopped while a stream was open")
	case err := <-done:
		t.Errorf("stopped while a stream was open: %v", err)
	case <-time.After(100 * time.Millisecond):
	}
	close(release)
	if got := <-body; got != "end" {
		t.Errorf("the stream ended with %q", got)
	}
	if err := <-done; err != nil {
		t.Error(err)
	}
}

func TestShutdownServesUntilTheLoadBalancerNoticed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, nil)
	a.drainDelay = 2 * time.Second
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- a.run(ctx) }()
	// a new connection each time, as a load balancer would open one
	client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	status := func(path string) int {
		resp, err := client.Get("http://" + a.servers[0].socket.Addr().String() + path)
		if err != nil {
			t.Errorf("%s: %v", path, err)
			return 0
		}
		defer resp.Body.Close()
		return resp.StatusCode
	}
	if got := status("/healthz"); got != http.StatusOK {
		t.Errorf("health before the shutdown: %d", got)
	}
	cancel()
	for deadline := time.Now().Add(time.Second); status("/healthz") != http.StatusServiceUnavailable; {
		if time.Now().After(deadline) {
			t.Fatal("the health check does not fail")
		}
		time.Sleep(5 * time.Millisecond)
	}
	if got := status("/unknown"); got != http.StatusNotFound {
		t.Errorf("a request during the delay got %d", got)
	}
	if err := <-done; err != nil {
		t.Error(err)
	}
}

func TestDeadWorkerStopsTheProcess(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, nil, worker{"catalog", func(context.Context) error { return nil }})
	a.drainDelay = time.Hour // must not apply
	if err := a.run(t.Context()); err == nil || !strings.Contains(err.Error(), "catalog stopped") {
		t.Errorf("got %v", err)
	}
}

func TestHealthcheck(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, nil)
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan error, 1)
	go func() { done <- a.run(ctx) }()
	addr := a.servers[0].socket.Addr().String()
	_, port, _ := strings.Cut(addr, ":")
	for _, listen := range []string{addr, ":" + port, "0.0.0.0:" + port} {
		if err := healthcheck(t.Context(), listen); err != nil {
			t.Errorf("%s: %v", listen, err)
		}
	}
	cancel()
	if err := <-done; err != nil {
		t.Error(err)
	}
	if healthcheck(t.Context(), addr) == nil {
		t.Error("a stopped gateway is healthy")
	}
}
