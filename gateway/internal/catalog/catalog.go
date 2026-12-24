// Package catalog keeps the list of models each provider connection offers.
package catalog

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/provider"
)

const (
	refreshEvery = 10 * time.Minute
	retryEvery   = time.Minute
	// pollEvery bounds how long a new connection has no models.
	pollEvery     = 2 * time.Second
	listTimeout   = 15 * time.Second // the console gives a connection test 20 seconds
	maxListBytes  = 8 << 20
	maxConcurrent = 8
)

// Why a listing failed before or after the provider answered.
var (
	ErrKey     = errors.New("provider key cannot be opened")
	ErrAddress = errors.New("provider address is not valid")
	ErrAnswer  = errors.New("answer is not a model list")
)

// StatusError reports a provider that answered a listing with an error status.
type StatusError struct{ Status int }

func (e *StatusError) Error() string {
	return fmt.Sprintf("provider answered with status %d", e.Status)
}

// Entry is what is known about one connection.
type Entry struct {
	// Models is the last list that could be read; nil before the first one.
	Models      []string
	RefreshedAt time.Time
	// Err is the failure of the latest attempt, if it failed.
	Err error
}

// settings are the parts of a connection that decide what it lists.
type settings struct {
	provider domain.ProviderKind
	baseURL  string
	key      string
}

type state struct {
	Entry
	settings settings
	triedAt  time.Time
}

// Catalog lists models in the background. It is safe for concurrent use.
type Catalog struct {
	config   gateway.ConfigSource
	upstream gateway.Upstream
	keys     gateway.KeyOpener
	log      *slog.Logger
	now      func() time.Time

	mu     sync.RWMutex
	states map[domain.ID]state
}

var _ gateway.ModelCatalog = (*Catalog)(nil)

// New returns an empty catalog; Run fills it.
func New(config gateway.ConfigSource, upstream gateway.Upstream, keys gateway.KeyOpener, log *slog.Logger) *Catalog {
	return &Catalog{
		config: config, upstream: upstream, keys: keys, log: log, now: time.Now,
		states: make(map[domain.ID]state),
	}
}

// Models returns the last good list, or false when there has been none.
func (c *Catalog) Models(id domain.ID) ([]string, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	s, ok := c.states[id]
	return s.Models, ok && s.Models != nil
}

// Entries returns everything known, by connection.
func (c *Catalog) Entries() map[domain.ID]Entry {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := make(map[domain.ID]Entry, len(c.states))
	for id, s := range c.states {
		out[id] = s.Entry
	}
	return out
}

// Run keeps the catalog fresh until ctx ends.
func (c *Catalog) Run(ctx context.Context) error {
	ticker := time.NewTicker(pollEvery)
	defer ticker.Stop()
	for {
		c.refresh(ctx)
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

// refresh lists every connection that is new, changed, failed or old.
func (c *Catalog) refresh(ctx context.Context) {
	slots := make(chan struct{}, maxConcurrent)
	var wg sync.WaitGroup
	for _, conn := range c.due() {
		select {
		case slots <- struct{}{}:
		case <-ctx.Done():
			wg.Wait()
			return
		}
		wg.Go(func() {
			defer func() { <-slots }()
			c.update(ctx, conn)
		})
	}
	wg.Wait()
}

func (c *Catalog) due() []*domain.Connection {
	connections := c.config.Snapshot().Connections
	now := c.now()
	c.mu.Lock()
	defer c.mu.Unlock()
	maps.DeleteFunc(c.states, func(id domain.ID, _ state) bool {
		return !slices.ContainsFunc(connections, func(conn *domain.Connection) bool { return conn.ID == id })
	})
	return slices.DeleteFunc(slices.Clone(connections), func(conn *domain.Connection) bool {
		s, known := c.states[conn.ID]
		wait := refreshEvery
		if s.Err != nil {
			wait = retryEvery
		}
		return known && s.settings == settingsOf(conn) && now.Sub(s.triedAt) < wait
	})
}

func settingsOf(c *domain.Connection) settings {
	return settings{provider: c.Provider, baseURL: c.BaseURL, key: c.EncryptedKey}
}

func (c *Catalog) update(ctx context.Context, conn *domain.Connection) {
	models, err := c.List(ctx, conn)
	if ctx.Err() != nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.states[conn.ID]
	s.settings, s.triedAt, s.Err = settingsOf(conn), c.now(), err
	if err != nil {
		c.log.WarnContext(ctx, "listing models failed", "connection", conn.Slug, "error", err)
	} else {
		s.Models, s.RefreshedAt = models, s.triedAt
	}
	c.states[conn.ID] = s
}

// List asks the provider for its models now, which also proves that the
// connection works. The result is never nil without an error.
func (c *Catalog) List(ctx context.Context, conn *domain.Connection) ([]string, error) {
	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	key := ""
	if conn.EncryptedKey != "" {
		var err error
		if key, err = c.keys.Open(conn.EncryptedKey); err != nil {
			return nil, fmt.Errorf("%w: %w", ErrKey, err)
		}
	}
	req, err := provider.ModelsRequest(ctx, conn, key)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrAddress, err)
	}
	resp, err := c.upstream.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, &StatusError{Status: resp.StatusCode}
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxListBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read model list: %w", err)
	}
	if len(body) > maxListBytes {
		return nil, fmt.Errorf("%w: too large", ErrAnswer)
	}
	models, err := provider.ParseModels(conn.Provider, body)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrAnswer, err)
	}
	return append([]string{}, models...), nil
}
