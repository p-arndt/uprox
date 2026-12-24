package gateway

import (
	"context"
	"log/slog"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/limits"
)

// Reloader reads the configuration again, now.
type Reloader interface {
	Load(ctx context.Context) error
}

// ModelLister asks a provider for its models.
type ModelLister interface {
	List(ctx context.Context, conn *domain.Connection) ([]string, error)
}

// Inspector answers the console's questions about the running configuration.
type Inspector struct {
	Config  ConfigSource
	Reload  Reloader
	Spend   SpendReader
	Catalog ModelCatalog
	Lister  ModelLister
	Log     *slog.Logger
}

// spendTimeout stays below the time the console waits for a page.
const spendTimeout = 2 * time.Second

// BudgetStatus is a budget with what is already spent of it.
type BudgetStatus struct {
	limits.BudgetExplanation
	// SpentUSD is nil when the spend cannot be read.
	SpentUSD *float64 `json:"spentUsd"`
}

// EffectiveLimits is limits.Explanation with the current spend per budget.
type EffectiveLimits struct {
	limits.Explanation
	// Budgets shadows the field of the same JSON name in Explanation.
	Budgets []BudgetStatus `json:"budgets"`
}

// TokenLimits explains the limits of a token.
func (i *Inspector) TokenLimits(ctx context.Context, id domain.ID) (*EffectiveLimits, error) {
	snap := i.Config.Snapshot()
	for _, token := range snap.TokensByHash {
		if token.ID == id {
			return i.explain(ctx, snap, token)
		}
	}
	return nil, apierr.New(apierr.NotFound, "Token not found")
}

// ProjectLimits explains what a token without limits of its own would get.
func (i *Inspector) ProjectLimits(ctx context.Context, id domain.ID) (*EffectiveLimits, error) {
	snap := i.Config.Snapshot()
	if snap.Projects[id] == nil {
		return nil, apierr.New(apierr.NotFound, "Project not found")
	}
	return i.explain(ctx, snap, &domain.Token{ProjectID: id})
}

func (i *Inspector) explain(ctx context.Context, snap *domain.Snapshot, token *domain.Token) (*EffectiveLimits, error) {
	effective, err := limits.Resolve(snap, token)
	if err != nil {
		return nil, err
	}
	out := &EffectiveLimits{Explanation: effective.Explain(), Budgets: []BudgetStatus{}}
	spent, known := i.spent(ctx, effective.Budgets(time.Now()))
	for _, b := range out.Explanation.Budgets {
		status := BudgetStatus{BudgetExplanation: b}
		if known {
			usd := spent[budgetRef{b.Source.Scope, b.Window}].Float64()
			status.SpentUSD = &usd
		}
		out.Budgets = append(out.Budgets, status)
	}
	return out, nil
}

// budgetRef is unique within one token, which has one level per scope.
type budgetRef struct {
	scope  domain.SpendScope
	window domain.Window
}

func (i *Inspector) spent(ctx context.Context, budgets []limits.Budget) (map[budgetRef]domain.USD, bool) {
	if len(budgets) == 0 {
		return nil, true
	}
	keys := make([]domain.SpendKey, len(budgets))
	for n, b := range budgets {
		keys[n] = b.Key
	}
	ctx, cancel := context.WithTimeout(ctx, spendTimeout)
	defer cancel()
	spent, err := i.Spend.Spent(ctx, keys)
	if err != nil {
		i.Log.WarnContext(ctx, "spend not readable for the console", "error", err)
		return nil, false
	}
	out := make(map[budgetRef]domain.USD, len(keys))
	for _, key := range keys {
		out[budgetRef{key.Scope, key.Window}] = spent[key]
	}
	return out, true
}

// TestConnection asks the provider for its models with the stored key.
func (i *Inspector) TestConnection(ctx context.Context, id domain.ID) ([]string, error) {
	// The console tests a connection right after writing it, which can be faster
	// than the notification. Without a reload a new connection would be unknown
	// and a changed one would be tested with its old key.
	if err := i.Reload.Load(ctx); err != nil {
		return nil, apierr.Wrap(apierr.Unavailable, err, "The configuration cannot be read")
	}
	conn := i.connection(id)
	if conn == nil {
		return nil, apierr.New(apierr.NotFound, "Connection not found")
	}
	return i.Lister.List(ctx, conn)
}

func (i *Inspector) connection(id domain.ID) *domain.Connection {
	for _, conn := range i.Config.Snapshot().Connections {
		if conn.ID == id {
			return conn
		}
	}
	return nil
}

// ConnectionModels is the last known model list of one connection.
type ConnectionModels struct {
	ID     domain.ID `json:"id"`
	Models []string  `json:"models"`
}

// AllModels lists the models of every connection. A connection that has not been
// listed yet has none.
func (i *Inspector) AllModels() []ConnectionModels {
	out := []ConnectionModels{}
	for _, conn := range i.Config.Snapshot().Connections {
		models, _ := i.Catalog.Models(conn.ID)
		if models == nil {
			models = []string{}
		}
		out = append(out, ConnectionModels{ID: conn.ID, Models: models})
	}
	return out
}
