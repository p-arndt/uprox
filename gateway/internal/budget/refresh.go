package budget

import (
	"context"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
)

// refresh returns the reads that must finish before the budgets can be judged,
// starting one for the stale pools nobody is reading yet. The caller holds mu.
func (l *Ledger) refresh(ctx context.Context, budgets []limits.Budget) []*read {
	now := l.now()
	l.prune(now)
	var waitFor []*read
	var stale []domain.SpendKey
	for _, b := range budgets {
		p := l.pools[b.Key]
		if p == nil {
			p = &pool{}
			l.pools[b.Key] = p
		}
		switch {
		case !p.readAt.IsZero() && now.Sub(p.readAt) < maxAge:
		case p.read != nil:
			waitFor = append(waitFor, p.read)
		default:
			stale = append(stale, b.Key)
		}
	}
	if len(stale) == 0 {
		return waitFor
	}
	r := &read{done: make(chan struct{}), committed: make(map[domain.SpendKey]domain.USD)}
	for _, key := range stale {
		l.pools[key].read = r
	}
	// Detached, because other requests wait for the same result.
	go l.load(context.WithoutCancel(ctx), r, stale)
	return append(waitFor, r)
}

func (l *Ledger) load(ctx context.Context, r *read, keys []domain.SpendKey) {
	defer close(r.done)
	ctx, cancel := context.WithTimeout(ctx, readTimeout)
	defer cancel()
	spent, err := l.reader.Spent(ctx, keys)

	l.mu.Lock()
	defer l.mu.Unlock()
	r.err = err
	for _, key := range keys {
		p := l.pools[key]
		if p == nil || p.read != r {
			continue
		}
		p.read = nil
		if err != nil {
			continue
		}
		p.recorded = add(spent[key], r.committed[key])
		p.inexact = r.committed[key] != 0
		p.readAt = l.now()
	}
}

func wait(ctx context.Context, reads []*read) error {
	for _, r := range reads {
		select {
		case <-r.done:
			if r.err != nil {
				return r.err
			}
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

// prune drops finished windows once a day. The grace period covers requests that
// began before the window ended. The caller holds mu.
func (l *Ledger) prune(now time.Time) {
	today := domain.WindowDay.Start(now)
	if today.Equal(l.prunedOn) {
		return
	}
	l.prunedOn = today
	for key, p := range l.pools {
		end := key.Start.AddDate(0, 0, 1)
		if key.Window == domain.WindowMonth {
			end = key.Start.AddDate(0, 1, 0)
		}
		if p.read == nil && now.After(end.Add(24*time.Hour)) {
			delete(l.pools, key)
		}
	}
	for id, h := range l.holds {
		alive := false
		for _, key := range h.keys {
			alive = alive || l.pools[key] != nil
		}
		if !alive {
			delete(l.holds, id)
		}
	}
}
