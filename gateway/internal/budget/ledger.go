// Package budget keeps spend within the budgets of every level.
package budget

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/limits"
)

const (
	// maxAge bounds how long another replica's spend stays unseen.
	maxAge = time.Second
	// readTimeout keeps a dead database from holding requests.
	readTimeout = 3 * time.Second
)

// Ledger decides whether a request fits its budgets. For each pool it compares
// the limit with the recorded spend plus everything pending: reservations of
// running requests and costs that are not committed yet.
//
// Handing an amount over from pending to recorded can briefly count it twice but
// never zero times, so a race can refuse a request and never let one through.
type Ledger struct {
	reader gateway.SpendReader
	now    func() time.Time

	mu       sync.Mutex
	pools    map[domain.SpendKey]*pool
	holds    map[string]*hold
	prunedOn time.Time
}

var _ gateway.FlushObserver = (*Ledger)(nil)

// pool is one budget in one window.
type pool struct {
	pending domain.USD
	// running is the part of pending that is only reserved.
	running  domain.USD
	recorded domain.USD
	readAt   time.Time // zero before the first read
	// inexact marks a figure that may count a just committed cost twice.
	inexact bool
	read    *read // the running read, if any
}

// read is one database query, shared by every request that needs its keys.
type read struct {
	done chan struct{}
	err  error
	// committed collects costs committed while the query runs, because its
	// result may or may not include them.
	committed map[domain.SpendKey]domain.USD
}

type hold struct {
	keys    []domain.SpendKey
	amount  domain.USD
	settled bool
}

// NewLedger returns an empty ledger. now is the clock, time.Now in production.
func NewLedger(reader gateway.SpendReader, now func() time.Time) *Ledger {
	return &Ledger{
		reader: reader,
		now:    now,
		pools:  make(map[domain.SpendKey]*pool),
		holds:  make(map[string]*hold),
	}
}

// Reserve sets an estimate aside in every budget, or returns an *apierr.Error:
// BudgetExceeded when one is used up, Unavailable when spend cannot be read.
func (l *Ledger) Reserve(ctx context.Context, requestID string, budgets []limits.Budget, amount domain.USD) error {
	if len(budgets) == 0 {
		return nil
	}
	rechecked := false
	for {
		l.mu.Lock()
		reads := l.refresh(ctx, budgets)
		if len(reads) == 0 {
			full, spent, inexact := l.exhausted(budgets)
			if full == nil {
				l.hold(requestID, budgets, max(amount, 0))
				l.mu.Unlock()
				return nil
			}
			if rechecked || !inexact {
				l.mu.Unlock()
				return exceeded(full, spent)
			}
			// a refusal must not rest on an amount that was counted twice
			rechecked = true
			for _, b := range budgets {
				l.pools[b.Key].readAt = time.Time{}
			}
		}
		l.mu.Unlock()
		if err := wait(ctx, reads); err != nil {
			return apierr.Wrap(apierr.Unavailable, err, "Budgets cannot be checked at the moment")
		}
	}
}

// exceeded explains a refusal. The holder of a token and the viewers of a
// project must not learn what the levels above may spend.
func exceeded(b *limits.Budget, spent bool) error {
	period := "Daily"
	if b.Key.Window == domain.WindowMonth {
		period = "Monthly"
	}
	state := "is used up"
	if !spent {
		state = "is reserved by requests that are still running"
	}
	message := fmt.Sprintf("%s budget of %s %s", period, gateway.LevelName(b.Key.Scope, b.Name), state)
	if b.Key.Scope == domain.ScopeProject || b.Key.Scope == domain.ScopeToken {
		message = fmt.Sprintf("%s ($%.2f)", message, b.Limit.Float64())
	}
	return apierr.New(apierr.BudgetExceeded, "%s", message)
}

// exhausted returns the first budget without room. spent is false when it only
// lacks room because of reservations, which mostly come back.
func (l *Ledger) exhausted(budgets []limits.Budget) (full *limits.Budget, spent, inexact bool) {
	for i := range budgets {
		p, limit := l.pools[budgets[i].Key], budgets[i].Limit
		if add(p.recorded, p.pending) >= limit {
			return &budgets[i], add(p.recorded, p.pending-p.running) >= limit, p.inexact
		}
	}
	return nil, false, false
}

func (l *Ledger) hold(requestID string, budgets []limits.Budget, amount domain.USD) {
	h := &hold{amount: amount, keys: make([]domain.SpendKey, len(budgets))}
	for i, b := range budgets {
		h.keys[i] = b.Key
	}
	l.holds[requestID] = h
	l.adjust(h.keys, amount, amount)
}

func (l *Ledger) adjust(keys []domain.SpendKey, pending, running domain.USD) {
	for _, key := range keys {
		// a pool is missing only when its window was pruned
		if p := l.pools[key]; p != nil {
			p.pending = max(add(p.pending, pending), 0)
			p.running = max(add(p.running, running), 0)
		}
	}
}

// reserved is the part of a hold that counts as running.
func (h *hold) reserved() domain.USD {
	if h.settled {
		return 0
	}
	return h.amount
}

// Settle replaces the reservation with the real cost. The cost stays pending
// until Flushed reports it as committed, so call it before queueing the record.
func (l *Ledger) Settle(requestID string, cost domain.USD) {
	l.mu.Lock()
	defer l.mu.Unlock()
	h := l.holds[requestID]
	if h == nil {
		return
	}
	cost = max(cost, 0)
	l.adjust(h.keys, cost-h.amount, -h.reserved())
	h.amount, h.settled = cost, true
}

// Release gives a reservation back. It does nothing for an unknown request.
func (l *Ledger) Release(requestID string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if h := l.holds[requestID]; h != nil {
		l.adjust(h.keys, -h.amount, -h.reserved())
		delete(l.holds, requestID)
	}
}

// Forfeit is for a settled cost whose record was lost: it will never show up in
// the database, so this replica keeps counting it until the window ends.
func (l *Ledger) Forfeit(requestID string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.holds, requestID)
}

// Flushed moves the cost of committed records from pending to recorded.
func (l *Ledger) Flushed(records []domain.RequestRecord) {
	l.mu.Lock()
	defer l.mu.Unlock()
	for i := range records {
		h := l.holds[records[i].RequestID]
		if h == nil {
			continue
		}
		delete(l.holds, records[i].RequestID)
		l.adjust(h.keys, -h.amount, -h.reserved())
		for _, key := range h.keys {
			l.commit(key, h.amount)
		}
	}
}

func (l *Ledger) commit(key domain.SpendKey, amount domain.USD) {
	p := l.pools[key]
	if p == nil || amount == 0 {
		return
	}
	p.recorded = add(p.recorded, amount)
	p.inexact = true
	if p.read != nil {
		p.read.committed[key] = add(p.read.committed[key], amount)
	}
}

// add saturates, because provider usage and limits are untrusted magnitudes.
func add(a, b domain.USD) domain.USD {
	sum := a + b
	if b > 0 && sum < a {
		return 1<<63 - 1
	}
	return sum
}
