package gateway

import (
	"context"
	"maps"
	"net/http"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// Model is one name a token may use.
type Model struct {
	ID string
	// Provider is empty for an alias, which can span several.
	Provider domain.ProviderKind
	// Price is nil when unknown, and for aliases.
	Price *domain.Price
}

// ListModels returns the names the token may use, in every spelling that
// routing accepts and that says something new.
func (s *Service) ListModels(ctx context.Context, req *Request) ([]Model, error) {
	var out []Model
	_, err := s.run(ctx, req, func(c *call) (*Reply, error) {
		out = s.visibleModels(c)
		s.record(ctx, c, outcome{status: domain.StatusOK, code: http.StatusOK})
		return &Reply{}, nil
	})
	return out, err
}

func (s *Service) visibleModels(c *call) []Model {
	snap := c.Principal.Snapshot
	var out []Model
	taken := make(map[string]bool)
	for _, name := range slices.Sorted(maps.Keys(snap.Aliases)) {
		if s.aliasUsable(c, name) {
			taken[name] = true
			out = append(out, Model{ID: name})
		}
	}
	served := make(map[string][]routing.Target)
	var order []string
	for _, conn := range snap.Connections {
		if !c.Principal.Limits.AllowsConnection(conn.ID) {
			continue
		}
		names, _ := s.Catalog.Models(conn.ID)
		for _, name := range names {
			t := routing.Target{Connection: conn, Model: name}
			if !allowsTarget(c.Principal.Limits, name, t) {
				continue
			}
			if served[name] == nil {
				order = append(order, name)
			}
			served[name] = append(served[name], t)
		}
	}
	add := func(id string, t routing.Target) {
		if taken[id] {
			return
		}
		taken[id] = true
		m := Model{ID: id, Provider: t.Connection.Provider}
		if price, ok := pricing.Lookup(snap.Prices, t.Model); ok {
			m.Price = &price
		}
		out = append(out, m)
	}
	for _, name := range order {
		add(name, served[name][0])
		if len(served[name]) > 1 {
			for _, t := range served[name] {
				add(qualified(t.Connection, name), t)
			}
		}
	}
	return out
}

// aliasUsable reports whether at least one target of the alias would be tried.
func (s *Service) aliasUsable(c *call, name string) bool {
	for _, ep := range []domain.Endpoint{domain.EndpointGenerate, domain.EndpointEmbeddings, domain.EndpointImages, domain.EndpointAudio} {
		targets, err := routing.Resolve(c.Principal.Snapshot, s.Catalog, routing.Query{
			Model: name, Endpoint: ep, AllowConnection: c.Principal.Limits.AllowsConnection,
		})
		if err != nil {
			continue
		}
		for _, t := range targets {
			if allowsTarget(c.Principal.Limits, name, t) {
				return true
			}
		}
	}
	return false
}
