package gateway

import (
	"errors"
	"sync"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// maxKept is what the response cache accepts at most.
const maxKept = 1 << 20

// sink writes to the client and remembers what the accounting needs.
type sink struct {
	w       StreamWriter
	now     func() time.Time
	firstAt time.Time
	keep    bool // a copy is wanted for the response cache
	copied  []byte
	// closed is set when the stream has already told the client how it ended.
	closed bool

	mu     sync.Mutex // guards w and lastAt against the keep-alive
	lastAt time.Time
}

// send writes one or more whole events and flushes them.
func (k *sink) send(p []byte) error {
	_, err := k.Write(p)
	return err
}

// Write implements io.Writer. Every write is flushed.
func (k *sink) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if k.firstAt.IsZero() {
		k.firstAt = k.now()
	}
	n, err := k.flush(p)
	if err != nil {
		return n, errors.Join(errClientGone, err)
	}
	if k.keep {
		if k.copied = append(k.copied, p...); len(k.copied) > maxKept {
			k.keep, k.copied = false, nil
		}
	}
	return n, nil
}

func (k *sink) flush(p []byte) (int, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	n, err := k.w.Write(p)
	if err == nil {
		err = k.w.Flush()
	}
	k.lastAt = time.Now()
	return n, err
}

// kept returns the whole stream, or nil when it was too long to keep.
func (k *sink) kept() []byte {
	if !k.keep {
		return nil
	}
	return k.copied
}

// signOfLife is an event that every client of the format ignores.
func signOfLife(format llm.Format) []byte {
	if format == llm.FormatMessages {
		return []byte("event: ping\ndata: {\"type\":\"ping\"}\n\n")
	}
	return []byte(": keep-alive\n\n")
}

// keepAlive sends ping after every period of silence. A model can think for
// minutes, and clients take a silent connection for a dead one. The caller must
// call stop, which waits for a ping that is being written.
func (k *sink) keepAlive(period time.Duration, ping []byte) (stop func()) {
	k.lastAt = time.Now()
	done := make(chan struct{})
	var running sync.WaitGroup
	running.Go(func() {
		timer := time.NewTimer(period)
		defer timer.Stop()
		for {
			select {
			case <-done:
				return
			case <-timer.C:
			}
			k.mu.Lock()
			wait := period - time.Since(k.lastAt)
			k.mu.Unlock()
			if wait <= 0 {
				if _, err := k.flush(ping); err != nil {
					return // the next event meets the same error and reports it
				}
				wait = period
			}
			timer.Reset(wait)
		}
	})
	return func() {
		close(done)
		running.Wait()
	}
}
