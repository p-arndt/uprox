// Package metrics counts what the gateway does and prints it in the Prometheus
// text format.
package metrics

import (
	"fmt"
	"io"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Metrics holds the counters of one process. Labels only take values from fixed
// sets, never from client input, so the number of series stays bounded.
type Metrics struct {
	requests       counterVec
	upstreamErrors counterVec
	cacheHits      atomic.Int64
	limiterErrors  atomic.Int64
	lostRecords    atomic.Int64
	activeStreams  atomic.Int64
	// snapshotAge is nil until WatchSnapshot is called.
	snapshotAge func() time.Duration
}

// New returns zeroed metrics.
func New() *Metrics { return &Metrics{} }

// Request counts a finished request.
func (m *Metrics) Request(endpoint string, status int) {
	m.requests.add(fmt.Sprintf("endpoint=%q,status=%q", endpoint, strconv.Itoa(status)))
}

// UpstreamError counts a failed attempt at a provider.
func (m *Metrics) UpstreamError(provider string) {
	m.upstreamErrors.add(fmt.Sprintf("provider=%q", provider))
}

// CacheHit counts an answer replayed from the response cache.
func (m *Metrics) CacheHit() { m.cacheHits.Add(1) }

// RateLimiterError counts a rate limit that could not be checked.
func (m *Metrics) RateLimiterError() { m.limiterErrors.Add(1) }

// LostRecord counts a request record the queue refused.
func (m *Metrics) LostRecord() { m.lostRecords.Add(1) }

// StreamStarted counts an open stream until the returned function is called.
func (m *Metrics) StreamStarted() (ended func()) {
	m.activeStreams.Add(1)
	return func() { m.activeStreams.Add(-1) }
}

// WatchSnapshot reports the age of the configuration. It is called once, before
// the metrics are shared.
func (m *Metrics) WatchSnapshot(age func() time.Duration) { m.snapshotAge = age }

// WriteTo prints every series.
func (m *Metrics) WriteTo(w io.Writer) (int64, error) {
	var b strings.Builder
	m.requests.print(&b, "uprox_requests_total", "Finished requests.")
	m.upstreamErrors.print(&b, "uprox_upstream_errors_total", "Failed attempts at a provider.")
	single(&b, "uprox_cache_hits_total", "counter", "Answers replayed from the response cache.", m.cacheHits.Load())
	single(&b, "uprox_rate_limiter_errors_total", "counter", "Rate limits that could not be checked.", m.limiterErrors.Load())
	single(&b, "uprox_request_log_lost_total", "counter", "Request records refused by the full queue.", m.lostRecords.Load())
	single(&b, "uprox_active_streams", "gauge", "Streams currently open.", m.activeStreams.Load())
	if m.snapshotAge != nil {
		single(&b, "uprox_config_snapshot_age_seconds", "gauge", "Time since the configuration was last read.", int64(m.snapshotAge().Seconds()))
	}
	n, err := io.WriteString(w, b.String())
	return int64(n), err
}

func header(b *strings.Builder, name, kind, help string) {
	fmt.Fprintf(b, "# HELP %s %s\n# TYPE %s %s\n", name, help, name, kind)
}

func single(b *strings.Builder, name, kind, help string, value int64) {
	header(b, name, kind, help)
	fmt.Fprintf(b, "%s %d\n", name, value)
}

type counterVec struct {
	mu     sync.Mutex
	values map[string]int64
}

func (c *counterVec) add(labels string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.values == nil {
		c.values = make(map[string]int64)
	}
	c.values[labels]++
}

func (c *counterVec) print(b *strings.Builder, name, help string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	header(b, name, "counter", help)
	for _, labels := range slices.Sorted(maps.Keys(c.values)) {
		fmt.Fprintf(b, "%s{%s} %d\n", name, labels, c.values[labels])
	}
}
