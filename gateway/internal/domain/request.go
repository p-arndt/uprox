package domain

import "time"

// Usage is normalised token usage. Input includes the cache tokens. Nil means
// the provider did not report the figure.
type Usage struct {
	Input, Output, CacheRead, CacheWrite *int64
	// CacheWriteLong is the part of CacheWrite kept for an hour. It is priced but
	// not logged on its own.
	CacheWriteLong *int64
}

// ContextTier names the rate card a request was billed against.
type ContextTier string

// The two rate cards.
const (
	TierStandard ContextTier = "standard"
	TierLong     ContextTier = "long"
)

// RequestStatus is the outcome stored in the request log.
type RequestStatus string

// Request outcomes. Denied means uprox refused; error means the call failed.
const (
	StatusOK     RequestStatus = "ok"
	StatusDenied RequestStatus = "deny"
	StatusError  RequestStatus = "error"
)

// RequestRecord is one row of the request log.
type RequestRecord struct {
	RequestID      string
	CreatedAt      time.Time
	Endpoint       Endpoint
	Route          string
	TeamID         ID
	ProjectID      ID
	TokenID        ID
	Environment    string
	Provider       ProviderKind
	ConnectionID   ID
	RequestedModel string
	Model          string
	Status         RequestStatus
	StatusCode     int
	Cost           *USD
	Saved          *USD
	Usage          Usage
	SavedInput     *int64
	SavedOutput    *int64
	ContextTier    ContextTier
	Latency        time.Duration
	FirstByte      time.Duration
	Streamed       bool
	Translated     bool
	IP             string
	Detail         string
}

// SpendScope is a level that owns a budget pool.
type SpendScope string

// The budget pools a request is charged to.
const (
	ScopeOrganization SpendScope = "organization"
	ScopeTeam         SpendScope = "team"
	ScopeProject      SpendScope = "project"
	ScopeToken        SpendScope = "token"
)

// OrganizationScopeID is the scope id of the single organization pool.
const OrganizationScopeID ID = "organization"

// Window is a budget period. Windows are calendar periods in UTC.
type Window string

// The budget windows.
const (
	WindowDay   Window = "day"
	WindowMonth Window = "month"
)

// Start returns the first instant of the window containing t.
func (w Window) Start(t time.Time) time.Time {
	t = t.UTC()
	if w == WindowMonth {
		return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
	}
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// SpendKey addresses one budget pool in one concrete window. It is comparable
// because Start is always built by Window.Start.
type SpendKey struct {
	Scope  SpendScope
	ID     ID
	Window Window
	Start  time.Time
}

// SpendKeys lists every pool the record is charged to.
func (r *RequestRecord) SpendKeys() []SpendKey {
	keys := make([]SpendKey, 0, 8)
	for _, s := range []struct {
		scope SpendScope
		id    ID
	}{
		{ScopeOrganization, OrganizationScopeID},
		{ScopeTeam, r.TeamID},
		{ScopeProject, r.ProjectID},
		{ScopeToken, r.TokenID},
	} {
		for _, w := range []Window{WindowDay, WindowMonth} {
			keys = append(keys, SpendKey{Scope: s.scope, ID: s.id, Window: w, Start: w.Start(r.CreatedAt)})
		}
	}
	return keys
}

// CachedResponse is a stored answer that can be replayed for free.
type CachedResponse struct {
	StatusCode  int
	ContentType string
	Body        []byte
	Cost        *USD
	Usage       Usage
}
