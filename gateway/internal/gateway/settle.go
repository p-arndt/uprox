package gateway

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// outcome is how a request ended.
type outcome struct {
	status    domain.RequestStatus
	code      int
	detail    string
	usage     domain.Usage
	cost      *domain.USD
	tier      domain.ContextTier
	firstByte time.Duration
	streamed  bool
	replayed  *domain.CachedResponse
	// capped is true when the provider reported more usage than is plausible.
	capped bool
}

func (o *outcome) note(text string) {
	if o.detail != "" {
		text = o.detail + "; " + text
	}
	o.detail = text
}

// fail records a request that ends without an answer and returns the error for
// the client.
func (s *Service) fail(ctx context.Context, c *call, err error) error {
	status, code, detail := classify(err)
	o := outcome{status: status, code: code, detail: detail}
	_, answered := errors.AsType[answeredError](err)
	if ctx.Err() != nil {
		o.status, o.code, o.detail = domain.StatusError, statusClientClosed, "client closed the request"
	}
	if a := c.current; a != nil && a.unsettled && (answered || ctx.Err() != nil) {
		// Nobody knows how far the provider got.
		a.charge(&o, a.estimate)
	}
	s.record(ctx, c, o)
	return err
}

// record settles the budget and queues the log row. It is called exactly once
// per request.
func (s *Service) record(ctx context.Context, c *call, o outcome) {
	rec := c.record(o, s.now())
	if o.capped {
		s.Log.WarnContext(ctx, "provider reported implausible usage, which was capped", "request_id", c.ID,
			"connection_id", string(rec.ConnectionID))
	}
	if o.cost != nil {
		// Settling comes first: once the row is queued, its flush may be
		// reported at any moment.
		s.Budgets.Settle(c.ID, *o.cost)
	} else {
		s.Budgets.Release(c.ID)
	}
	if err := s.Recorder.Record(rec); err != nil {
		s.Budgets.Forfeit(c.ID)
		s.Metrics.LostRecord()
		s.Log.ErrorContext(ctx, "request record lost", "request_id", c.ID, "error", err)
	}
	s.Metrics.Request(string(c.Endpoint), o.code)
}

func (c *call) record(o outcome, now time.Time) domain.RequestRecord {
	token := c.Principal.Token
	detail := slices.Clone(c.notes)
	if c.current != nil {
		detail = append(detail, c.current.notes...)
	}
	if o.detail != "" {
		detail = append(detail, o.detail)
	}
	rec := domain.RequestRecord{
		RequestID:      c.ID,
		CreatedAt:      c.started,
		Endpoint:       c.Endpoint,
		Route:          c.Route,
		TeamID:         c.Principal.TeamID,
		ProjectID:      token.ProjectID,
		TokenID:        token.ID,
		Environment:    token.Environment,
		RequestedModel: c.model,
		Status:         o.status,
		StatusCode:     o.code,
		Cost:           o.cost,
		Usage:          o.usage,
		ContextTier:    o.tier,
		Latency:        c.elapsed(now),
		FirstByte:      o.firstByte,
		Streamed:       o.streamed,
		IP:             c.IP,
		Detail:         strings.Join(detail, "; "),
	}
	if a := c.current; a != nil {
		rec.Provider = a.target.Connection.Provider
		rec.ConnectionID = a.target.Connection.ID
		rec.Model = a.target.Model
		rec.Translated = a.plan != nil && a.plan.translated()
	}
	if hit := o.replayed; hit != nil {
		rec.Saved, rec.SavedInput, rec.SavedOutput = hit.Cost, hit.Usage.Input, hit.Usage.Output
	}
	return rec
}
