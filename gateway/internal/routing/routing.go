// Package routing decides which provider connections serve a model name.
package routing

import (
	"errors"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/provider"
)

// Catalog knows which models a connection listed. It returns false for a
// connection that has not been listed.
type Catalog interface {
	Models(domain.ID) ([]string, bool)
}

// Target is one way to serve a request.
type Target struct {
	Connection *domain.Connection
	// Model is the name to send upstream.
	Model string
}

// Query describes what is being asked for.
type Query struct {
	Model    string
	Endpoint domain.Endpoint
	// AllowConnection filters connections; nil allows all.
	AllowConnection func(domain.ID) bool
}

// Resolve returns the targets for a model name in the order to try them. An
// exact alias expands to its targets; any other name gives exactly one. The
// error is an *apierr.Error: NotFound when nothing serves the name,
// PermissionDenied when only disallowed connections do.
func Resolve(snap *domain.Snapshot, cat Catalog, q Query) ([]Target, error) {
	if q.Model == "" {
		return nil, apierr.Field("model", "A model is required")
	}
	r := resolver{snap: snap, cat: cat, q: q}
	if alias, ok := snap.Aliases[q.Model]; ok {
		return r.alias(alias)
	}
	target, err := r.one(q.Model)
	if err != nil {
		return nil, err
	}
	return []Target{target}, nil
}

type resolver struct {
	snap *domain.Snapshot
	cat  Catalog
	q    Query
}

// alias expands the targets, leaving out those that cannot be used. Targets are
// plain names, so one that equals an alias is not expanded again.
func (r resolver) alias(a domain.Alias) ([]Target, error) {
	var out []Target
	denied := false
	for _, name := range a.Targets {
		t, err := r.one(name)
		if err != nil {
			e, ok := errors.AsType[*apierr.Error](err)
			denied = denied || (ok && e.Kind == apierr.PermissionDenied)
			continue
		}
		out = append(out, t)
	}
	switch {
	case len(out) > 0:
		return out, nil
	case denied:
		return nil, r.denied()
	}
	return nil, r.notFound()
}

func (r resolver) denied() error {
	return apierr.New(apierr.PermissionDenied, "This token may not use a provider that serves model %q", r.q.Model)
}

func (r resolver) notFound() error {
	return apierr.New(apierr.NotFound, "Model %q was not found", r.q.Model)
}

func (r resolver) allowed(c *domain.Connection) bool {
	return r.q.AllowConnection == nil || r.q.AllowConnection(c.ID)
}

func (r resolver) supports(c *domain.Connection) (provider.Definition, bool) {
	d, ok := provider.Lookup(c.Provider)
	return d, ok && d.Supports(r.q.Endpoint)
}

// one resolves a name that is not an alias.
func (r resolver) one(name string) (Target, error) {
	if slug, model, ok := strings.Cut(name, "/"); ok && model != "" {
		i := slices.IndexFunc(r.snap.Connections, func(c *domain.Connection) bool { return c.Slug == slug })
		if i >= 0 {
			return r.forced(r.snap.Connections[i], model)
		}
	}
	candidates := r.claiming(name)
	if len(candidates) == 0 {
		candidates = r.catchAll()
	}
	if len(candidates) == 0 {
		return Target{}, r.notFound()
	}
	i := slices.IndexFunc(candidates, r.allowed)
	if i < 0 {
		return Target{}, r.denied()
	}
	return Target{Connection: candidates[i], Model: name}, nil
}

// forced uses the connection the client named, whether or not it lists the model.
func (r resolver) forced(c *domain.Connection, model string) (Target, error) {
	if !r.allowed(c) {
		return Target{}, r.denied()
	}
	if _, ok := r.supports(c); !ok {
		return Target{}, apierr.New(apierr.NotFound, "Connection %q does not offer this endpoint", c.Slug)
	}
	return Target{Connection: c, Model: model}, nil
}

// claiming lists the connections that claim the model: those whose catalog
// lists it, then those that only match by name prefix. A listing is evidence
// while a prefix is a guess, but catalogs can omit dated and aliased names.
func (r resolver) claiming(model string) []*domain.Connection {
	lower := strings.ToLower(model)
	var listed, prefixed []*domain.Connection
	for _, c := range r.snap.Connections {
		d, ok := r.supports(c)
		if !ok {
			continue
		}
		models, _ := r.cat.Models(c.ID)
		switch {
		case slices.Contains(models, model):
			listed = append(listed, c)
		case slices.ContainsFunc(d.ModelPrefixes, func(p string) bool { return strings.HasPrefix(lower, p) }):
			prefixed = append(prefixed, c)
		}
	}
	return append(listed, prefixed...)
}

// catchAll lists the connections that may serve a name nothing claims.
func (r resolver) catchAll() []*domain.Connection {
	var out []*domain.Connection
	for _, c := range r.snap.Connections {
		d, ok := r.supports(c)
		if !ok || !d.AcceptsAnyModel {
			continue
		}
		// a known custom or Ollama catalog is complete, and it lacks the model;
		// Azure deployments may be callable without being listed
		if _, known := r.cat.Models(c.ID); known && c.Provider != domain.ProviderAzure {
			continue
		}
		out = append(out, c)
	}
	return out
}
