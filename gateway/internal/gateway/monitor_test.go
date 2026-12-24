package gateway

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
)

type fixedConfig struct{ snap domain.Snapshot }

func (f *fixedConfig) Snapshot() *domain.Snapshot { return &f.snap }

func TestSnapshotMonitor(t *testing.T) {
	t.Parallel()
	var logs bytes.Buffer
	start := time.Now()
	config := &fixedConfig{domain.Snapshot{LoadedAt: start}}
	m := NewSnapshotMonitor(config, slog.New(slog.NewTextHandler(&logs, nil)))
	now := start
	m.now = func() time.Time { return now }
	for _, step := range []struct {
		age, loaded time.Duration
		want        string
	}{
		{time.Minute, 0, ""},
		{3 * time.Minute, 0, "level=WARN"},
		{4 * time.Minute, 0, "level=WARN"},
		{4 * time.Minute, 4 * time.Minute, "fresh again"},
		{4 * time.Minute, 4 * time.Minute, ""},
	} {
		logs.Reset()
		now, config.snap.LoadedAt = start.Add(step.age), start.Add(step.loaded)
		m.check(t.Context())
		if got := logs.String(); (step.want == "") != (got == "") || !strings.Contains(got, step.want) {
			t.Errorf("%+v logged %q", step, got)
		}
	}
	now = now.Add(90 * time.Second)
	counters := metrics.New()
	counters.WatchSnapshot(m.Age)
	var out strings.Builder
	if _, err := counters.WriteTo(&out); err != nil || !strings.Contains(out.String(), "uprox_config_snapshot_age_seconds 90\n") {
		t.Errorf("metrics: %v\n%s", err, out.String())
	}
}
