package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"time"
)

// run serves until ctx ends or a part fails, then shuts down in order.
func (a *app) run(ctx context.Context) error {
	// The workers outlive ctx, because draining requests still need them.
	workCtx, stopWorkers := context.WithCancel(context.WithoutCancel(ctx))
	defer stopWorkers()
	failed := make(chan error, len(a.workers)+len(a.servers))
	var workers, servers sync.WaitGroup
	for _, w := range a.workers {
		workers.Go(func() {
			err := w.run(workCtx)
			if workCtx.Err() == nil {
				failed <- fmt.Errorf("%s stopped: %w", w.name, errors.Join(errUnexpected, err))
			}
		})
	}
	for _, l := range a.servers {
		servers.Go(func() {
			if err := l.server.Serve(l.socket); !errors.Is(err, http.ErrServerClosed) {
				failed <- fmt.Errorf("server stopped: %w", err)
			}
		})
	}
	a.log.InfoContext(ctx, "ready")

	var cause error
	select {
	case <-ctx.Done():
		a.leave(context.WithoutCancel(ctx))
	case cause = <-failed:
	}
	err := a.shutdown(context.WithoutCancel(ctx))
	stopWorkers()
	workers.Wait()
	servers.Wait()
	a.pool.Close()
	a.log.InfoContext(ctx, "stopped")
	return errors.Join(cause, err)
}

var errUnexpected = errors.New("unexpected end")

// leave keeps serving while the health check fails, so that a load balancer has
// stopped sending new connections before the socket closes. A process that broke
// skips this and stops at once.
func (a *app) leave(ctx context.Context) {
	a.log.InfoContext(ctx, "leaving", "delay", a.drainDelay)
	a.public.Drain()
	time.Sleep(a.drainDelay)
}

// shutdown lets open streams finish, then writes what they cost.
func (a *app) shutdown(ctx context.Context) error {
	a.log.InfoContext(ctx, "draining", "timeout", a.drainTimeout)
	a.public.Drain()
	a.drain(ctx)

	ctx, cancel := context.WithTimeout(ctx, flushTimeout)
	defer cancel()
	// Each step feeds the next: handlers queue records, the recorder writes them.
	return errors.Join(a.public.Wait(ctx), a.service.Wait(ctx), a.recorder.Close(ctx))
}

func (a *app) drain(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, a.drainTimeout)
	defer cancel()
	for _, l := range a.servers {
		if err := l.server.Shutdown(ctx); err != nil {
			a.log.WarnContext(ctx, "cutting open requests", "error", err)
			// Closing cancels the request contexts, so the handlers return.
			_ = l.server.Close()
		}
	}
}
