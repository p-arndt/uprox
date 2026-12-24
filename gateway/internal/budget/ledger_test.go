package budget

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
)

var testDay = time.Date(2026, 5, 4, 12, 0, 0, 0, time.UTC)

// database is a SpendReader with the commit order of the real recorder.
type database struct {
	mu    sync.Mutex
	spent map[domain.SpendKey]domain.USD
	reads atomic.Int32
	err   error
	block chan struct{}
}

func (d *database) Spent(ctx context.Context, keys []domain.SpendKey) (map[domain.SpendKey]domain.USD, error) {
	d.reads.Add(1)
	if d.block != nil {
		select {
		case <-d.block:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	out := make(map[domain.SpendKey]domain.USD)
	for _, k := range keys {
		out[k] = d.spent[k]
	}
	return out, d.err
}

func (d *database) commit(records []domain.RequestRecord) {
	d.mu.Lock()
	defer d.mu.Unlock()
	for i := range records {
		for _, k := range records[i].SpendKeys() {
			d.spent[k] += *records[i].Cost
		}
	}
}

func newDatabase() *database { return &database{spent: make(map[domain.SpendKey]domain.USD)} }

func tokenBudget(limit domain.USD) []limits.Budget {
	key := domain.SpendKey{Scope: domain.ScopeToken, ID: "k", Window: domain.WindowDay, Start: domain.WindowDay.Start(testDay)}
	return []limits.Budget{{Key: key, Name: "ci", Limit: limit}}
}

func record(id string, cost domain.USD) domain.RequestRecord {
	return domain.RequestRecord{RequestID: id, CreatedAt: testDay, TokenID: "k", Cost: &cost}
}

func fixedClock() time.Time { return testDay }

func kindOf(t *testing.T, err error) apierr.Kind {
	t.Helper()
	e, ok := errors.AsType[*apierr.Error](err)
	if !ok {
		t.Fatalf("got %v, want an *apierr.Error", err)
	}
	return e.Kind
}

func TestReservationLifecycle(t *testing.T) {
	t.Parallel()
	l := NewLedger(newDatabase(), fixedClock)
	budgets := tokenBudget(10)
	reserve := func(id string, amount domain.USD) error { return l.Reserve(t.Context(), id, budgets, amount) }

	if err := reserve("a", 10); err != nil {
		t.Fatal(err)
	}
	err := reserve("b", 1)
	if kindOf(t, err) != apierr.BudgetExceeded || !strings.Contains(err.Error(), `Daily budget of token "ci" is reserved by requests that are still running ($0.00)`) {
		t.Fatalf("over budget: %v", err)
	}
	l.Settle("a", 4)
	l.Settle("a", 10)
	if err := reserve("b", 1); err == nil || !strings.Contains(err.Error(), "is used up") {
		t.Fatalf("a spent budget: %v", err)
	}
	l.Settle("a", 4)
	if err := reserve("c", 6); err != nil {
		t.Fatalf("settling did not free the difference: %v", err)
	}
	if reserve("d", 0) == nil {
		t.Fatal("a full budget accepted a request that costs nothing")
	}
	l.Release("c")
	l.Release("c")
	if err := reserve("e", 0); err != nil {
		t.Fatalf("release did not free the reservation: %v", err)
	}
	l.Settle("e", 100)
	l.Forfeit("e")
	l.Release("e")
	if reserve("f", 0) == nil {
		t.Error("a cost whose record was lost no longer counts")
	}
}

func TestZeroBudgetRefusesEverything(t *testing.T) {
	t.Parallel()
	if NewLedger(newDatabase(), fixedClock).Reserve(t.Context(), "a", tokenBudget(0), 0) == nil {
		t.Error("a budget of zero let a request through")
	}
}

func TestUnreadableSpendFailsClosed(t *testing.T) {
	t.Parallel()
	db := newDatabase()
	db.err = errors.New("down")
	l := NewLedger(db, fixedClock)
	if err := l.Reserve(t.Context(), "a", tokenBudget(10), 1); kindOf(t, err) != apierr.Unavailable {
		t.Errorf("got %v", err)
	}
	if err := l.Reserve(t.Context(), "a", nil, 1); err != nil {
		t.Errorf("a request without budgets needs no spend: %v", err)
	}
}

func TestReadsAreShared(t *testing.T) {
	t.Parallel()
	db := newDatabase()
	db.block = make(chan struct{})
	l := NewLedger(db, fixedClock)
	var wg sync.WaitGroup
	for i := range 50 {
		wg.Go(func() {
			if err := l.Reserve(t.Context(), fmt.Sprint(i), tokenBudget(100), 1); err != nil {
				t.Error(err)
			}
		})
	}
	time.Sleep(20 * time.Millisecond)
	close(db.block)
	wg.Wait()
	if n := db.reads.Load(); n != 1 {
		t.Errorf("%d reads for 50 concurrent requests", n)
	}
}

// A commit that lands while a read is running may be missing from its result.
func TestCommitDuringReadIsNotLost(t *testing.T) {
	t.Parallel()
	db := newDatabase()
	var clock atomic.Int64
	now := func() time.Time { return testDay.Add(time.Duration(clock.Load())) }
	l := NewLedger(db, now)
	if err := l.Reserve(t.Context(), "a", tokenBudget(10), 10); err != nil {
		t.Fatal(err)
	}
	l.Settle("a", 10)
	clock.Store(int64(2 * maxAge))
	db.block = make(chan struct{})
	result := make(chan error, 1)
	go func() { result <- l.Reserve(t.Context(), "b", tokenBudget(10), 1) }()
	for db.reads.Load() < 2 {
		time.Sleep(time.Millisecond)
	}
	l.Flushed([]domain.RequestRecord{record("a", 10)})
	db.block <- struct{}{}
	go func() { db.commit([]domain.RequestRecord{record("a", 10)}); close(db.block) }()
	if err := <-result; kindOf(t, err) != apierr.BudgetExceeded {
		t.Errorf("got %v", err)
	}
}

// Workers, a batching recorder and constantly expiring reads must never admit
// more than the budget holds, and must not strand any of it either.
func TestNeverOverspendsUnderConcurrency(t *testing.T) {
	t.Parallel()
	const limit = 200
	db := newDatabase()
	var ticks atomic.Int64
	// every look at the clock moves it, so cached figures expire all the time
	now := func() time.Time { return testDay.Add(time.Duration(ticks.Add(1)) * 50 * time.Millisecond) }
	l := NewLedger(db, now)
	queue := make(chan domain.RequestRecord, 1000)
	written := make(chan struct{})
	go func() {
		defer close(written)
		for rec := range queue {
			batch := []domain.RequestRecord{rec}
			for len(queue) > 0 {
				batch = append(batch, <-queue)
			}
			db.commit(batch)
			l.Flushed(batch)
		}
	}()
	var admitted, running, peak atomic.Int64
	attempt := func(id string) bool {
		if err := l.Reserve(context.Background(), id, tokenBudget(limit), 1); err != nil {
			return false
		}
		peak.Store(max(peak.Load(), running.Add(1)))
		admitted.Add(1)
		l.Settle(id, 1)
		running.Add(-1)
		queue <- record(id, 1)
		return true
	}
	var wg sync.WaitGroup
	for w := range 16 {
		wg.Go(func() {
			for i := range 100 {
				attempt(fmt.Sprintf("%d-%d", w, i))
			}
		})
	}
	wg.Wait()
	for i := range limit {
		if !attempt(fmt.Sprintf("rest-%d", i)) {
			break
		}
	}
	close(queue)
	<-written
	if got := admitted.Load(); got != limit {
		t.Errorf("admitted %d requests of 1, budget %d", got, limit)
	}
	if len(l.holds) != 0 || l.pools[tokenBudget(limit)[0].Key].pending != 0 {
		t.Errorf("left %d holds behind", len(l.holds))
	}
}

func TestFinishedWindowsArePruned(t *testing.T) {
	t.Parallel()
	now := testDay
	l := NewLedger(newDatabase(), func() time.Time { return now })
	if err := l.Reserve(t.Context(), "a", tokenBudget(10), 5); err != nil {
		t.Fatal(err)
	}
	now = testDay.AddDate(0, 0, 3)
	next := tokenBudget(10)
	next[0].Key.Start = domain.WindowDay.Start(now)
	if err := l.Reserve(t.Context(), "b", next, 5); err != nil {
		t.Fatal(err)
	}
	if len(l.pools) != 1 || len(l.holds) != 1 {
		t.Errorf("%d pools and %d holds left", len(l.pools), len(l.holds))
	}
	l.Settle("a", 1)
	l.Release("a")
}
