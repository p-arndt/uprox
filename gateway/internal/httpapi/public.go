// Package httpapi exposes the gateway over HTTP. It translates between HTTP and
// package gateway and decides nothing itself.
package httpapi

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const routeHealth = "GET /healthz"

// PublicOptions configures the public API.
type PublicOptions struct {
	Service *gateway.Service
	Config  gateway.ConfigSource
	Log     *slog.Logger
	// MaxBodyBytes bounds forms, MaxJSONBytes everything else but file uploads.
	MaxBodyBytes   int64
	MaxJSONBytes   int64
	TrustedProxies []netip.Prefix
	// ReadPause ends a request body that stalls; zero selects the default.
	ReadPause time.Duration
}

// Public is the API that clients call.
type Public struct {
	opts     PublicOptions
	handler  http.Handler
	running  sync.WaitGroup
	draining atomic.Bool
}

// bodyKind is how a route takes its request body.
type bodyKind int

const (
	bodyNone bodyKind = iota
	bodyJSON
	bodyForm
	bodyFile
)

// route is one entry of the public API.
type route struct {
	pattern  string
	endpoint domain.Endpoint
	format   llm.Format
	body     bodyKind
	serve    func(ctx context.Context, req *gateway.Request, r *http.Request) (*gateway.Reply, error)
}

// NewPublic builds the public handler.
func NewPublic(opts PublicOptions) *Public {
	if opts.ReadPause <= 0 {
		opts.ReadPause = defaultReadPause
	}
	p := &Public{opts: opts}
	mux := http.NewServeMux()
	for _, rt := range p.routes() {
		mux.HandleFunc(rt.pattern, p.handle(rt))
	}
	mux.HandleFunc("GET /v1/models", p.listModels)
	mux.HandleFunc("GET /v1/model/info", p.modelInfo)
	mux.HandleFunc(routeHealth, p.health)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, r, formatOf(r), apierr.New(apierr.NotFound, "Unknown route"))
	})
	p.handler = &middleware{
		next: mux, log: opts.Log, trusted: opts.TrustedProxies, readPause: opts.ReadPause,
		onPanic: func(w http.ResponseWriter, r *http.Request) {
			writeError(w, r, formatOf(r), apierr.New(apierr.Internal, "Internal gateway error"))
		},
	}
	return p
}

func (p *Public) routes() []route {
	s := p.opts.Service
	plain := func(serve func(context.Context, *gateway.Request) (*gateway.Reply, error)) func(context.Context, *gateway.Request, *http.Request) (*gateway.Reply, error) {
		return func(ctx context.Context, req *gateway.Request, _ *http.Request) (*gateway.Reply, error) {
			return serve(ctx, req)
		}
	}
	files := func(content bool) func(context.Context, *gateway.Request, *http.Request) (*gateway.Reply, error) {
		return func(ctx context.Context, req *gateway.Request, r *http.Request) (*gateway.Reply, error) {
			return s.Files(ctx, req, r.Method, r.PathValue("id"), content)
		}
	}
	native := func(ctx context.Context, req *gateway.Request, r *http.Request) (*gateway.Reply, error) {
		return s.NativeGemini(ctx, req, r.PathValue("action"))
	}
	nativeModels := func(ctx context.Context, req *gateway.Request, r *http.Request) (*gateway.Reply, error) {
		return s.NativeGeminiModels(ctx, req, r.PathValue("model"))
	}
	// FormatChat stands for "OpenAI errors" on the routes without a format.
	const openAI = llm.FormatChat
	return []route{
		{"POST /v1/responses", domain.EndpointGenerate, llm.FormatResponses, bodyJSON, plain(s.Generate)},
		{"POST /v1/messages", domain.EndpointGenerate, llm.FormatMessages, bodyJSON, plain(s.Generate)},
		{"POST /v1/chat/completions", domain.EndpointGenerate, llm.FormatChat, bodyJSON, plain(s.Generate)},
		{"POST /v1/messages/count_tokens", domain.EndpointGenerate, llm.FormatMessages, bodyJSON, plain(s.CountTokens)},
		{"POST /v1/embeddings", domain.EndpointEmbeddings, openAI, bodyJSON, plain(s.Embeddings)},
		{"POST /v1/images/generations", domain.EndpointImages, openAI, bodyJSON, plain(s.GenerateImage)},
		{"POST /v1/images/edits", domain.EndpointImages, openAI, bodyForm, plain(s.EditImage)},
		{"POST /v1/audio/transcriptions", domain.EndpointAudio, openAI, bodyForm, plain(s.Transcribe)},
		{"POST /v1/realtime/client_secrets", domain.EndpointRealtime, openAI, bodyJSON, plain(s.RealtimeSecret)},
		{"GET /v1/files", domain.EndpointFiles, openAI, bodyNone, files(false)},
		{"POST /v1/files", domain.EndpointFiles, openAI, bodyFile, files(false)},
		{"GET /v1/files/{id}", domain.EndpointFiles, openAI, bodyNone, files(false)},
		{"DELETE /v1/files/{id}", domain.EndpointFiles, openAI, bodyNone, files(false)},
		{"GET /v1/files/{id}/content", domain.EndpointFiles, openAI, bodyNone, files(true)},
		{"GET /v1beta/models", domain.EndpointModels, llm.FormatGemini, bodyNone, nativeModels},
		{"GET /v1beta/models/{model}", domain.EndpointModels, llm.FormatGemini, bodyNone, nativeModels},
		{"POST /v1beta/models/{action...}", domain.EndpointGenerate, llm.FormatGemini, bodyJSON, native},
	}
}

// ServeHTTP implements http.Handler.
func (p *Public) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p.running.Add(1)
	defer p.running.Done()
	p.handler.ServeHTTP(w, r)
}

// Wait blocks until every handler has returned or ctx ends. Closing a server
// does not wait for the handlers it interrupts, and those still have costs to
// record.
func (p *Public) Wait(ctx context.Context) error {
	done := make(chan struct{})
	go func() {
		p.running.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return fmt.Errorf("wait for handlers: %w", ctx.Err())
	}
}

func (p *Public) handle(rt route) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// The token and the rate limit come first, so that neither strangers nor
		// floods can make the gateway read large bodies.
		req, err := p.request(r, rt.endpoint, rt.format)
		if err == nil {
			err = p.admit(r, req)
		}
		if err == nil {
			err = p.readBody(w, r, rt.body, req)
		}
		if err != nil {
			writeError(w, r, rt.format, err)
			return
		}
		reply, err := rt.serve(r.Context(), req, r)
		if err != nil {
			writeError(w, r, rt.format, err)
			return
		}
		writeReply(w, r, rt.format, reply)
	}
}

func (p *Public) admit(r *http.Request, req *gateway.Request) error {
	if action := r.PathValue("action"); action != "" {
		return p.opts.Service.AdmitNative(r.Context(), req, action)
	}
	return p.opts.Service.Admit(r.Context(), req)
}

func (p *Public) request(r *http.Request, ep domain.Endpoint, format llm.Format) (*gateway.Request, error) {
	principal, err := p.opts.Service.Authenticate(tokenFrom(r.Header))
	if err != nil {
		return nil, err
	}
	m := metaFrom(r.Context())
	_, path, _ := strings.Cut(r.Pattern, " ")
	return &gateway.Request{
		Principal: principal,
		ID:        m.requestID,
		Route:     path,
		Endpoint:  ep,
		Format:    format,
		IP:        m.ip,
		Header:    r.Header,
		Query:     r.URL.Query(),
	}, nil
}

func (p *Public) readBody(w http.ResponseWriter, r *http.Request, kind bodyKind, req *gateway.Request) error {
	var err error
	switch kind {
	case bodyNone:
	case bodyJSON:
		req.Body, err = p.readJSON(w, r)
	case bodyForm:
		req.Upload, err = p.bodyReader(w, r, p.opts.MaxBodyBytes)
		req.UploadSize = r.ContentLength
	case bodyFile:
		req.Upload, err = p.bodyReader(w, r, max(p.opts.MaxBodyBytes, maxFileBytes))
		req.UploadSize = r.ContentLength
	}
	return err
}

// Drain makes the health check fail, so that no new traffic is sent here. Running
// and arriving requests are still served.
func (p *Public) Drain() { p.draining.Store(true) }

// health ignores the age of the configuration. In a database outage every replica
// is stale at once, and taking them all out would stop the requests that need no
// database.
func (p *Public) health(w http.ResponseWriter, _ *http.Request) {
	snap := p.opts.Config.Snapshot()
	if p.draining.Load() || snap == nil || snap.LoadedAt.IsZero() {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// formatOf picks the error format for requests that no route claims.
func formatOf(r *http.Request) llm.Format {
	switch path := r.URL.Path; {
	case strings.HasPrefix(path, "/v1beta"):
		return llm.FormatGemini
	case strings.HasPrefix(path, "/v1/messages"), r.Header.Get("Anthropic-Version") != "":
		return llm.FormatMessages
	}
	return llm.FormatChat
}

// NewServer returns a server with the timeouts that are safe for streams.
func NewServer(handler http.Handler, log *slog.Logger) *http.Server {
	return &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    64 << 10,
		ErrorLog:          slog.NewLogLogger(log.Handler(), slog.LevelWarn),
	}
}

// writeReply sends an answer from the service.
func writeReply(w http.ResponseWriter, r *http.Request, format llm.Format, reply *gateway.Reply) {
	for name, values := range reply.Header {
		w.Header()[name] = values
	}
	out := newPacedWriter(w)
	if reply.Stream == nil {
		w.WriteHeader(reply.Status)
		// A client that has left cannot be told about it.
		_, _ = out.Write(reply.Body)
		return
	}
	// nginx would otherwise hold a stream back.
	w.Header().Set("X-Accel-Buffering", "no")
	w.WriteHeader(reply.Status)
	err := reply.Stream(out)
	switch {
	case err == nil:
	case errors.Is(err, gateway.ErrTruncated):
		panic(http.ErrAbortHandler) // the only way to signal a cut body
	default:
		_, _ = out.Write(describe(err).event(format, metaFrom(r.Context()).requestID))
		_ = out.Flush()
	}
}
