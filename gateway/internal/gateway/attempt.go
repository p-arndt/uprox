package gateway

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
	"github.com/p-arndt/uprox/gateway/internal/provider"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

const (
	maxErrorBody  = 256 << 10
	maxAnswerBody = 128 << 20 // images arrive as base64
)

// plan is how one target serves a request. Endpoints differ only in the plans
// they make; everything after that is shared.
type plan struct {
	method      string // POST when empty
	url         string
	contentType string
	header      http.Header
	// open returns the request body and its size, -1 when unknown. It is called
	// only once the request may be sent. nil means no body.
	open func() (io.Reader, int64)

	// format is the shape of the provider's answer; empty for the OpenAI shapes
	// outside text generation.
	format      llm.Format
	promptBytes int
	maxOutput   int
	// unbilled marks calls that cost nothing, such as counting tokens.
	unbilled bool
	// unmetered marks calls whose usage never reaches the gateway.
	unmetered bool
	// media marks answers that are pictures, which cannot be counted like text.
	media bool
	// nested are the other models the request names, premium the fields that
	// select a rate the price table does not have.
	nested  []nestedModel
	premium []string
	// opaque answers are copied through without looking at them.
	opaque bool

	cacheBody []byte // identifies the request in the response cache, nil if it must not be cached

	// references returns the provider files that the request body names.
	references func() ([]string, error)
	// accept sees a complete successful answer before the client does. Its error
	// takes the place of the answer.
	accept func(body []byte) error

	// convert and stream translate the answer; both are nil on passthrough.
	convert func(body []byte) (converted, error)
	stream  func() *translator
	dropped []string
	// hideUsage removes the usage chunk that the client did not ask for.
	hideUsage bool
}

func (p *plan) translated() bool { return p.convert != nil }

// inspect notes what else a native request asks for.
func (p *plan) inspect(doc *rawjson.Object) (err error) {
	p.premium = findPremium(doc)
	p.nested, err = findNested(doc)
	return err
}

// converted is a complete answer in the client's format.
type converted struct {
	body  []byte
	usage usage.Report
	// known is false when the provider reported no usage.
	known bool
}

// attempt is one try at one target.
type attempt struct {
	target   routing.Target
	plan     *plan
	price    domain.Price
	priced   bool
	prices   map[string]domain.Price
	budgeted bool
	// estimate is what the request may cost, reserved while it runs.
	estimate domain.USD
	notes    []string
	cacheKey string
	// unsettled is true while the provider may be working on the request, so
	// that a failure in this phase may have cost money.
	unsettled bool
}

// route tries the targets in order until one answers.
func (s *Service) route(ctx context.Context, c *call, targets []routing.Target, planFor func(routing.Target) (*plan, error)) (*Reply, error) {
	c.targets = len(targets)
	var last error
	for i, target := range targets {
		reply, err := s.try(ctx, c, target, planFor)
		if err == nil {
			return reply, nil
		}
		if last != nil && errors.Is(err, errCannotReplay) {
			return nil, last
		}
		last = err
		if i == len(targets)-1 || ctx.Err() != nil || !retryable(err) {
			break
		}
		s.Budgets.Release(c.ID)
		c.notes = append(c.notes, "failed over from "+target.Connection.Slug)
	}
	return nil, last
}

func (s *Service) try(ctx context.Context, c *call, target routing.Target, planFor func(routing.Target) (*plan, error)) (*Reply, error) {
	a := &attempt{target: target}
	c.current = a
	p, err := planFor(target)
	if err != nil {
		return nil, err
	}
	a.plan = p
	// Files can only be uploaded to OpenAI, so only there can one belong to
	// another project.
	if target.Connection.Provider == domain.ProviderOpenAI && p.references != nil {
		ids, err := p.references()
		if err != nil {
			return nil, err
		}
		if err := s.checkReferences(ctx, c, target, ids); err != nil {
			return nil, err
		}
	}
	if err := checkNested(c, target, p.nested); err != nil {
		return nil, err
	}
	a.prices = c.Principal.Snapshot.Prices
	a.price, a.priced = pricing.Lookup(a.prices, target.Model)
	a.estimate = a.reservation()
	for _, field := range p.premium {
		a.notes = append(a.notes, field+" selects a rate that is not in the price table")
	}
	if reply := s.replay(ctx, c, a); reply != nil {
		return reply, nil
	}
	if err := s.reserve(ctx, c, a); err != nil {
		return nil, err
	}
	resp, err := s.send(ctx, c, a)
	if err != nil {
		s.Metrics.UpstreamError(string(target.Connection.Provider))
		return nil, err
	}
	switch {
	case p.opaque:
		return s.copyReply(ctx, c, a, resp), nil
	case isEventStream(resp.Header) && p.accept == nil && (!p.translated() || p.stream != nil):
		return s.streamReply(ctx, c, a, resp), nil
	}
	defer func() { _ = resp.Body.Close() }()
	return s.bufferedReply(ctx, c, a, resp)
}

func (s *Service) reserve(ctx context.Context, c *call, a *attempt) error {
	budgets := c.Principal.Limits.Budgets(c.started)
	if len(budgets) == 0 || a.plan.unbilled {
		return nil
	}
	a.budgeted = true
	if err := a.enforceable(budgets[0]); err != nil {
		return err
	}
	if !s.Recorder.Accepting() {
		return apierr.New(apierr.Unavailable, "Spend cannot be recorded at the moment")
	}
	return s.Budgets.Reserve(ctx, c.ID, budgets, a.estimate)
}

// send performs the call and returns only successful answers.
func (s *Service) send(ctx context.Context, c *call, a *attempt) (*http.Response, error) {
	req, upload, err := s.newRequest(ctx, c, a)
	if err != nil {
		return nil, err
	}
	a.unsettled = true
	resp, err := s.Upstream.Do(req)
	if err != nil {
		if uploadErr := upload.failure(); uploadErr != nil {
			a.unsettled = false
			return nil, uploadErr
		}
		return nil, s.unreachable(ctx, c, a, err)
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return resp, nil
	}
	defer func() { _ = resp.Body.Close() }()
	a.unsettled = false
	return nil, s.refused(ctx, c, a, resp)
}

func (s *Service) unreachable(ctx context.Context, c *call, a *attempt, cause error) error {
	if ctx.Err() == nil {
		s.Log.WarnContext(ctx, "provider call failed", "request_id", c.ID,
			"connection", a.target.Connection.Slug, "error", cause)
	}
	return apierr.Wrap(apierr.UpstreamUnavailable, cause, "The provider could not be reached")
}

func (s *Service) newRequest(ctx context.Context, c *call, a *attempt) (*http.Request, *upload, error) {
	conn, p := a.target.Connection, a.plan
	key := ""
	if conn.EncryptedKey != "" {
		var err error
		if key, err = s.Keys.Open(conn.EncryptedKey); err != nil {
			s.Log.ErrorContext(ctx, "provider key cannot be opened", "connection", conn.Slug, "error", err)
			return nil, nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider connection is misconfigured")
		}
	}
	method := p.method
	if method == "" {
		method = http.MethodPost
	}
	var body io.Reader
	var up *upload
	size := int64(0)
	if p.open != nil {
		if body, size = p.open(); c.Upload != nil {
			up = &upload{r: body}
			body = up
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, p.url, body)
	if err != nil {
		return nil, nil, misconfigured(err)
	}
	if body != nil {
		req.ContentLength = size
		req.Header.Set("Content-Type", p.contentType)
	}
	for name, values := range p.header {
		req.Header[name] = values
	}
	provider.SetAuth(req.Header, conn, key)
	return req, up, nil
}

func misconfigured(err error) error {
	return apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider connection is misconfigured")
}

// refused turns an error answer into an error for the client.
func (s *Service) refused(ctx context.Context, c *call, a *attempt, resp *http.Response) error {
	// An unreadable error body only costs the explanation.
	body, _ := io.ReadAll(io.LimitReader(resp.Body, maxErrorBody))
	s.Log.InfoContext(ctx, "provider refused the request", "request_id", c.ID,
		"connection", a.target.Connection.Slug, "status", resp.StatusCode)
	e := &UpstreamError{Status: resp.StatusCode, Header: replyHeaders(resp.Header), Message: providerMessage(body)}
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		// The client's own token is fine, and this message can quote part of
		// the provider key.
		return apierr.New(apierr.UpstreamUnavailable, "The provider rejected the gateway's credentials")
	case resp.StatusCode < 400 || resp.StatusCode > 599:
		return apierr.New(apierr.UpstreamUnavailable, "The provider gave an unexpected answer")
	case e.Message == "":
		e.Message = fmt.Sprintf("The provider answered with status %d", resp.StatusCode)
	case !a.plan.translated():
		e.Body = body
	}
	return e
}

func (s *Service) bufferedReply(ctx context.Context, c *call, a *attempt, resp *http.Response) (*Reply, error) {
	firstByte := s.now().Sub(c.started)
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxAnswerBody+1))
	if err != nil {
		// The provider has done the work, so another target would do it twice.
		_ = s.unreachable(ctx, c, a, err)
		return nil, answeredError{apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider's answer broke off")}
	}
	if len(body) > maxAnswerBody {
		return nil, answeredError{apierr.New(apierr.UpstreamUnavailable, "The provider's answer is too large")}
	}
	if a.plan.accept != nil {
		if err := a.plan.accept(body); err != nil {
			return nil, err
		}
	}
	header := replyHeaders(resp.Header)
	out := converted{body: body}
	if a.plan.translated() {
		if out, err = a.plan.convert(body); err != nil {
			s.Log.WarnContext(ctx, "provider answer cannot be translated", "request_id", c.ID, "error", err)
			return nil, answeredError{apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider's answer could not be translated")}
		}
		header.Set("Content-Type", "application/json")
	} else {
		out.usage, out.known = readUsage(a.plan.format, body)
	}
	text := usage.TextBytes(a.plan.format, body)
	if !strings.Contains(resp.Header.Get("Content-Type"), "json") {
		text = len(body) // a plain transcript
	}
	o := outcome{status: domain.StatusOK, code: resp.StatusCode, firstByte: firstByte}
	a.bill(&o, out.usage, out.known, true, delivery{text: text})
	s.record(ctx, c, o)
	s.store(ctx, c, a, o, resp.StatusCode, header.Get("Content-Type"), out.body)
	a.decorate(header)
	return &Reply{Status: resp.StatusCode, Header: header, Body: out.body}, nil
}

// decorate adds the gateway's own headers.
func (a *attempt) decorate(h http.Header) {
	if a.cacheKey != "" {
		h.Set(HeaderCache, "MISS")
	}
	for _, name := range a.plan.dropped {
		h.Add(HeaderDropped, name)
	}
}

func (c *call) elapsed(now time.Time) time.Duration { return now.Sub(c.started) }
