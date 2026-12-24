package postgres

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// limitColumns must stay in the order of limitRow.targets.
const limitColumns = `allowed_connections::text[], allowed_models, daily_budget_usd::text,
	monthly_budget_usd::text, requests_per_minute, cache_ttl_seconds`

// limitRow receives the limit columns every level shares.
type limitRow struct {
	connections []string
	models      []string
	daily       *string
	monthly     *string
	rpm         *int
	cacheTTL    *int64
}

func (l *limitRow) targets(before ...any) []any {
	return append(before, &l.connections, &l.models, &l.daily, &l.monthly, &l.rpm, &l.cacheTTL)
}

// limits keeps NULL arrays nil and empty arrays empty, because the two mean
// "no restriction" and "nothing allowed".
func (l *limitRow) limits() (domain.Limits, error) {
	out := domain.Limits{AllowedModels: l.models, RequestsPerMinute: l.rpm}
	if l.connections != nil {
		out.AllowedConnections = make([]domain.ID, len(l.connections))
		for i, id := range l.connections {
			out.AllowedConnections[i] = domain.ID(id)
		}
	}
	var err error
	if out.DailyBudget, err = optionalUSD(l.daily); err != nil {
		return out, fmt.Errorf("daily budget: %w", err)
	}
	if out.MonthlyBudget, err = optionalUSD(l.monthly); err != nil {
		return out, fmt.Errorf("monthly budget: %w", err)
	}
	if l.cacheTTL != nil {
		ttl := time.Duration(*l.cacheTTL) * time.Second
		out.CacheTTL = &ttl
	}
	return out, nil
}

func optionalUSD(s *string) (*domain.USD, error) {
	if s == nil {
		return nil, nil
	}
	v, err := domain.ParseUSD(*s)
	if err != nil {
		return nil, err
	}
	return &v, nil
}

func loadOrganization(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	query := "select " + limitColumns + " from settings where id = 1"
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		var l limitRow
		if err := row.Scan(l.targets()...); err != nil {
			return err
		}
		var err error
		snap.Organization, err = l.limits()
		return err
	})
}

func loadTeams(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	query := "select id::text, name, " + limitColumns + " from team where deleted_at is null"
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		var l limitRow
		t := &domain.Team{}
		if err := row.Scan(l.targets(&t.ID, &t.Name)...); err != nil {
			return err
		}
		var err error
		t.Limits, err = l.limits()
		snap.Teams[t.ID] = t
		return err
	})
}

func loadProjects(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	query := "select id::text, team_id::text, name, " + limitColumns + " from project where deleted_at is null"
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		var l limitRow
		p := &domain.Project{}
		if err := row.Scan(l.targets(&p.ID, &p.TeamID, &p.Name)...); err != nil {
			return err
		}
		if _, ok := snap.Teams[p.TeamID]; !ok {
			return nil
		}
		var err error
		p.Limits, err = l.limits()
		snap.Projects[p.ID] = p
		return err
	})
}

func loadTokens(ctx context.Context, tx pgx.Tx, snap *domain.Snapshot) error {
	query := "select id::text, project_id::text, name, environment, hashed_token, endpoints, expires_at, " +
		limitColumns + " from token where revoked_at is null"
	return forEach(ctx, tx, query, func(row pgx.CollectableRow) error {
		var l limitRow
		var hash string
		var endpoints []string
		t := &domain.Token{}
		if err := row.Scan(l.targets(&t.ID, &t.ProjectID, &t.Name, &t.Environment, &hash, &endpoints, &t.ExpiresAt)...); err != nil {
			return err
		}
		// Projects of deleted teams are already absent, which covers both levels.
		if _, ok := snap.Projects[t.ProjectID]; !ok {
			return nil
		}
		for _, e := range endpoints {
			t.Endpoints = append(t.Endpoints, domain.Endpoint(e))
		}
		var err error
		t.Limits, err = l.limits()
		snap.TokensByHash[hash] = t
		return err
	})
}
