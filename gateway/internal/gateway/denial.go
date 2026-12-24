package gateway

import (
	"fmt"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// LevelName names a level inside a sentence, e.g. project "Billing bot".
func LevelName(scope domain.SpendScope, name string) string {
	if scope == domain.ScopeOrganization {
		return "the organization"
	}
	return fmt.Sprintf("%s %q", scope, name)
}

func sentenceStart(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

// refusingLevel finds the first level that says no by itself.
func refusingLevel(e *limits.Effective, allows func(*limits.Effective) bool) string {
	for _, l := range e.Levels {
		if !allows(&limits.Effective{Levels: []limits.Level{l}}) {
			return sentenceStart(LevelName(l.Scope, l.Name))
		}
	}
	return "A limit"
}

func modelDenied(e *limits.Effective, requested string, t routing.Target) error {
	level := refusingLevel(e, func(one *limits.Effective) bool { return allowsModel(one, requested, t) })
	return apierr.New(apierr.PermissionDenied, "%s does not allow model %s", level, requested)
}

func connectionDenied(e *limits.Effective, conn *domain.Connection, purpose string) error {
	level := refusingLevel(e, func(one *limits.Effective) bool { return one.AllowsConnection(conn.ID) })
	denied := apierr.New(apierr.PermissionDenied, "%s does not allow the provider connection for %s", level, purpose)
	denied.Err = Detail(fmt.Sprintf("%s does not allow connection %s for %s", level, conn.Slug, purpose))
	return denied
}

func endpointDenied(token *domain.Token, ep domain.Endpoint) error {
	return apierr.New(apierr.PermissionDenied, "%s does not allow the %s endpoint",
		sentenceStart(LevelName(domain.ScopeToken, token.Name)), ep)
}

func rateDenied(e *limits.Effective) *apierr.Error {
	name := "the token"
	for _, l := range e.Levels {
		if rpm := l.Limits.RequestsPerMinute; rpm != nil && *rpm == e.RequestsPerMinute {
			name = LevelName(l.Scope, l.Name)
			break
		}
	}
	return apierr.New(apierr.RateLimited, "Rate limit of %s is reached (%d requests per minute per token)", name, e.RequestsPerMinute)
}
