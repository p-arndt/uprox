package gateway

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// Principal is who is asking, with the configuration that applies to the whole
// request. Later changes only affect later requests.
type Principal struct {
	Snapshot *domain.Snapshot
	Token    *domain.Token
	TeamID   domain.ID
	Limits   *limits.Effective
}

// Authenticate looks up a token secret. The error is an *apierr.Error.
func (s *Service) Authenticate(secret string) (*Principal, error) {
	snap := s.Config.Snapshot()
	if snap == nil || snap.LoadedAt.IsZero() {
		return nil, apierr.New(apierr.Unavailable, "The gateway is starting")
	}
	// Hashing first makes the lookup independent of how much of a guess is right.
	sum := sha256.Sum256([]byte(secret))
	token := snap.TokensByHash[hex.EncodeToString(sum[:])]
	if secret == "" || token == nil {
		return nil, apierr.New(apierr.Unauthenticated, "Missing or invalid API key")
	}
	if token.Expired(s.now()) {
		return nil, apierr.New(apierr.Unauthenticated, "This API key has expired")
	}
	effective, err := limits.Resolve(snap, token)
	if err != nil {
		return nil, err
	}
	p := &Principal{Snapshot: snap, Token: token, Limits: effective}
	if project := snap.Projects[token.ProjectID]; project != nil {
		p.TeamID = project.TeamID
	}
	return p, nil
}

// Admit checks what can be decided without the body: the endpoint and the rate
// limit. Calling it before the body is read keeps a flood cheap. A refused
// request is recorded. The methods that serve requests admit those that were not
// admitted before.
func (s *Service) Admit(ctx context.Context, req *Request) error {
	if req.admitted {
		return nil
	}
	req.admitted = true
	c := &call{Request: req, started: s.now()}
	// A refused request counts towards the rate limit like any other.
	err := s.checkRate(ctx, c)
	if err == nil {
		err = checkEndpoint(c)
	}
	if err != nil {
		return s.fail(ctx, c, err)
	}
	return nil
}

func checkEndpoint(c *call) error {
	allowed := c.Principal.Token.Endpoints
	if len(allowed) > 0 && !slices.Contains(allowed, c.Endpoint) {
		return endpointDenied(c.Principal.Token, c.Endpoint)
	}
	return nil
}

func (s *Service) checkRate(ctx context.Context, c *call) error {
	perMinute := c.Principal.Limits.RequestsPerMinute
	if perMinute <= 0 {
		return nil
	}
	decision, err := s.Limiter.Allow(ctx, c.Principal.Token.ID, perMinute)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		// The limit protects against floods, not against spend, so a database
		// problem must not stop all traffic.
		s.Metrics.RateLimiterError()
		s.Log.ErrorContext(ctx, "rate limit not checked, letting the request pass", "request_id", c.ID, "error", err)
		return nil
	}
	if !decision.Allowed {
		e := rateDenied(c.Principal.Limits)
		e.RetryAfter = decision.RetryAfter
		return e
	}
	return nil
}

// resolve returns the targets the token may use for a model name, in order.
func (s *Service) resolve(c *call, model string) ([]routing.Target, error) {
	c.model = model
	query := routing.Query{Model: model, Endpoint: c.Endpoint, AllowConnection: c.Principal.Limits.AllowsConnection}
	found, err := routing.Resolve(c.Principal.Snapshot, s.Catalog, query)
	if e, ok := errors.AsType[*apierr.Error](err); ok && e.Kind == apierr.PermissionDenied {
		// Routing does not know the levels, so ask it who would have served.
		query.AllowConnection = nil
		if all, unrestricted := routing.Resolve(c.Principal.Snapshot, s.Catalog, query); unrestricted == nil && len(all) > 0 {
			return nil, connectionDenied(c.Principal.Limits, all[0].Connection, "model "+model)
		}
	}
	if err != nil {
		return nil, err
	}
	allowed := slices.DeleteFunc(slices.Clone(found), func(t routing.Target) bool {
		return !allowsTarget(c.Principal.Limits, model, t)
	})
	if len(allowed) == 0 {
		return nil, modelDenied(c.Principal.Limits, model, found[0])
	}
	return allowed, nil
}

// allowsTarget accepts every name an administrator could have written on an
// allowlist for this target.
func allowsTarget(e *limits.Effective, requested string, t routing.Target) bool {
	return e.AllowsConnection(t.Connection.ID) && allowsModel(e, requested, t)
}

func allowsModel(e *limits.Effective, requested string, t routing.Target) bool {
	return e.AllowsModel(requested, t.Model, qualified(t.Connection, t.Model))
}

func qualified(c *domain.Connection, model string) string { return c.Slug + "/" + model }
