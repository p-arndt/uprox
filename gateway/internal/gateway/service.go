package gateway

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"sync"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
	"github.com/p-arndt/uprox/gateway/internal/limits"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Upstream sends requests to providers.
type Upstream interface {
	Do(req *http.Request) (*http.Response, error)
}

// BudgetLedger keeps requests within their budgets. A reservation is addressed
// by its request id and ends in Release, or in Settle followed by the record.
type BudgetLedger interface {
	// Reserve returns an *apierr.Error when a budget is used up or unreadable.
	Reserve(ctx context.Context, requestID string, budgets []limits.Budget, amount domain.USD) error
	Settle(requestID string, cost domain.USD)
	Release(requestID string)
	// Forfeit keeps a settled cost charged although its record was lost.
	Forfeit(requestID string)
}

// Deps are the collaborators of a Service. All but KeepAlive are required.
type Deps struct {
	Config   ConfigSource
	Catalog  ModelCatalog
	Limiter  RateLimiter
	Recorder Recorder
	Budgets  BudgetLedger
	Cache    ResponseCache
	Keys     KeyOpener
	// FileOwners keeps the files of the projects apart.
	FileOwners FileOwners
	Upstream   Upstream
	Metrics    *metrics.Metrics
	Log        *slog.Logger
	// KeepAlive is the silence after which a translated stream sends a sign of
	// life; zero selects the default.
	KeepAlive time.Duration
}

// Service runs requests. It is safe for concurrent use.
type Service struct {
	Deps
	now func() time.Time

	// background tracks cache writes that outlive their request. slots bounds
	// them; a write that finds no slot is skipped, since caching is optional.
	background sync.WaitGroup
	slots      chan struct{}
}

const (
	maxBackgroundWrites = 64
	// defaultKeepAlive is well below the timeouts of proxies and SDKs.
	defaultKeepAlive = 15 * time.Second
)

// New returns a Service.
func New(deps Deps) *Service {
	if deps.KeepAlive <= 0 {
		deps.KeepAlive = defaultKeepAlive
	}
	return &Service{Deps: deps, now: time.Now, slots: make(chan struct{}, maxBackgroundWrites)}
}

// Wait blocks until background work is done or ctx ends.
func (s *Service) Wait(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		s.background.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Request is one authenticated client request, free of HTTP server types.
type Request struct {
	Principal *Principal
	// ID is unique per request and names the budget reservation.
	ID string
	// Route is the public route pattern, for the request log.
	Route    string
	Endpoint domain.Endpoint
	// Format is the client's wire format.
	Format llm.Format
	IP     string
	// Header holds the client's headers. Only an allowlist is ever forwarded.
	Header http.Header
	Query  url.Values
	// Body is the complete body of a JSON request.
	Body []byte
	// Upload is the body of a request that is streamed; UploadSize is -1 when
	// unknown.
	Upload     io.Reader
	UploadSize int64

	admitted bool
}

// Reply is a successful answer. Failures are returned as errors.
type Reply struct {
	Status int
	Header http.Header
	Body   []byte
	// Stream is set instead of Body for an answer that is still arriving. It
	// must be called exactly once, because it settles the request. An error is
	// for the client, who is still connected and has seen the headers.
	Stream func(w StreamWriter) error
}

// StreamWriter receives a streamed answer.
type StreamWriter interface {
	io.Writer
	// Flush sends what was written to the client now.
	Flush() error
}

// call is the state of one request while it runs. It belongs to one goroutine.
type call struct {
	*Request
	started time.Time
	model   string // as the client wrote it
	targets int
	// current is the attempt that a failure is attributed to.
	current *attempt
	notes   []string
}

// run wraps the work of an endpoint so that every request is recorded once.
func (s *Service) run(ctx context.Context, req *Request, work func(c *call) (*Reply, error)) (*Reply, error) {
	if err := s.Admit(ctx, req); err != nil {
		return nil, err
	}
	c := &call{Request: req, started: s.now()}
	reply, err := work(c)
	if err != nil {
		return nil, s.fail(ctx, c, err)
	}
	return reply, nil
}
