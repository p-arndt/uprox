package gateway

import (
	"context"
	"log/slog"
	"time"
)

const (
	// maxSnapshotAge is a few missed reloads. Beyond it, revoked tokens may still
	// work.
	maxSnapshotAge = 2 * time.Minute
	monitorEvery   = time.Minute
)

// SnapshotMonitor warns while the gateway works with an old configuration. It
// keeps working: requests without a budget must survive a database outage.
type SnapshotMonitor struct {
	config ConfigSource
	log    *slog.Logger
	now    func() time.Time
	stale  bool
}

// NewSnapshotMonitor returns a monitor; Run starts it.
func NewSnapshotMonitor(config ConfigSource, log *slog.Logger) *SnapshotMonitor {
	return &SnapshotMonitor{config: config, log: log, now: time.Now}
}

// Age is the time since the configuration was last read.
func (m *SnapshotMonitor) Age() time.Duration { return m.now().Sub(m.config.Snapshot().LoadedAt) }

// Run checks the age until ctx ends.
func (m *SnapshotMonitor) Run(ctx context.Context) error {
	ticker := time.NewTicker(monitorEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
			m.check(ctx)
		}
	}
}

func (m *SnapshotMonitor) check(ctx context.Context) {
	age := m.Age()
	stale := age > maxSnapshotAge
	switch {
	case stale:
		m.log.WarnContext(ctx, "configuration is stale, revoked tokens may still work", "age", age.Round(time.Second))
	case m.stale:
		m.log.InfoContext(ctx, "configuration is fresh again")
	}
	m.stale = stale
}
