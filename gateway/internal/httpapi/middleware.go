package httpapi

import (
	"context"
	"crypto/rand"
	"errors"
	"log/slog"
	"net/http"
	"net/netip"
	"time"
)

// HeaderRequestID carries the id under which a request is logged.
const HeaderRequestID = "X-Uprox-Request-Id"

// meta is what the middleware knows about a request.
type meta struct {
	requestID string
	ip        string
}

type metaKey struct{}

func metaFrom(ctx context.Context) meta {
	m, _ := ctx.Value(metaKey{}).(meta)
	return m
}

// statusWriter remembers what was sent.
type statusWriter struct {
	http.ResponseWriter
	status int
	bytes  int64
	body   *trackedBody
	// discard is how long to wait for a body that was not read.
	discard time.Duration
}

func (s *statusWriter) WriteHeader(code int) {
	s.begin(code)
	s.ResponseWriter.WriteHeader(code)
}

// begin runs before the first byte of the answer. If the body has not been read
// by then, the server tries to, and must not wait for a client that stalls.
func (s *statusWriter) begin(code int) {
	if s.status != 0 {
		return
	}
	s.status = code
	if !s.body.ended.Load() {
		_ = http.NewResponseController(s.ResponseWriter).SetReadDeadline(time.Now().Add(s.discard))
	}
}

func (s *statusWriter) Write(b []byte) (int, error) {
	s.begin(http.StatusOK)
	n, err := s.ResponseWriter.Write(b)
	s.bytes += int64(n)
	return n, err
}

// Unwrap lets http.ResponseController reach the connection.
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// middleware wraps a mux with everything that applies to each request.
type middleware struct {
	next    http.Handler
	log     *slog.Logger
	trusted []netip.Prefix
	// readPause shortens the wait for unread bodies when it is set.
	readPause time.Duration
	onPanic   func(http.ResponseWriter, *http.Request)
}

func (mw *middleware) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// An id from the client is ignored: it names budget reservations and log
	// rows, so it must be unique and unforgeable.
	m := meta{requestID: "req_" + rand.Text(), ip: clientIP(r, mw.trusted)}
	body := &trackedBody{ReadCloser: r.Body}
	body.ended.Store(r.Body == http.NoBody)
	sw := &statusWriter{ResponseWriter: w, body: body, discard: discardPause}
	if mw.readPause > 0 {
		sw.discard = min(sw.discard, mw.readPause)
	}
	// The deadline of the previous request on this connection still applies.
	_ = http.NewResponseController(w).SetWriteDeadline(time.Time{})
	secure(w.Header())
	w.Header().Set(HeaderRequestID, m.requestID)
	r = r.WithContext(context.WithValue(r.Context(), metaKey{}, m))
	r.Body = body
	defer mw.finish(sw, r, time.Now())
	mw.next.ServeHTTP(sw, r)
}

// finish logs the request and turns a panic into an error answer.
func (mw *middleware) finish(w *statusWriter, r *http.Request, started time.Time) {
	failure := recover()
	aborted := false
	if failure != nil {
		err, ok := failure.(error)
		aborted = ok && errors.Is(err, http.ErrAbortHandler)
		if !aborted {
			// The value may quote request data, so only its type is logged.
			mw.log.ErrorContext(r.Context(), "panic in handler",
				"request_id", metaFrom(r.Context()).requestID, "type", typeName(failure))
			// Half an answer cannot be turned into an error any more.
			aborted = w.status != 0
		}
		if !aborted {
			mw.onPanic(w, r)
		}
	}
	mw.logAccess(w, r, started)
	if aborted {
		panic(http.ErrAbortHandler)
	}
}

func (mw *middleware) logAccess(w *statusWriter, r *http.Request, started time.Time) {
	// The pattern and not the path: a client that puts its token into the
	// address must not find it in the logs.
	route := r.Pattern
	level := slog.LevelInfo
	switch route {
	case "":
		route = "unmatched"
	case routeHealth:
		level = slog.LevelDebug
	}
	m := metaFrom(r.Context())
	mw.log.LogAttrs(r.Context(), level, "request",
		slog.String("request_id", m.requestID),
		slog.String("route", route),
		slog.Int("status", w.status),
		slog.Int64("bytes", w.bytes),
		slog.Duration("duration", time.Since(started)),
		slog.String("ip", m.ip),
	)
}

func secure(h http.Header) {
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cache-Control", "no-store")
}
