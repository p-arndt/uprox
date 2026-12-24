// Package upstream is the HTTP client for provider calls.
package upstream

import (
	"context"
	"crypto/tls"
	"errors"
	"io"
	"net"
	"net/http"
	"time"
)

// ErrIdle reports a provider that stopped sending in the middle of an answer.
var ErrIdle = errors.New("upstream sent nothing for too long")

// Options tunes a Client; zero values select the defaults.
type Options struct {
	// BlockPrivate also refuses loopback and private addresses. Link-local and
	// metadata addresses are always refused.
	BlockPrivate bool
	// HeaderTimeout bounds the wait for the first byte. An unstreamed answer
	// with long reasoning takes minutes. Default 10 minutes.
	HeaderTimeout time.Duration
	// IdleTimeout bounds the pause between two reads of a body. Default 5 minutes.
	IdleTimeout time.Duration
	// UserAgent identifies the gateway to providers.
	UserAgent string
}

// Client sends requests to providers. It is safe for concurrent use.
type Client struct {
	http      *http.Client
	idle      time.Duration
	userAgent string
}

// New returns a Client with one connection pool.
func New(opts Options) *Client {
	if opts.HeaderTimeout <= 0 {
		opts.HeaderTimeout = 10 * time.Minute
	}
	if opts.IdleTimeout <= 0 {
		opts.IdleTimeout = 5 * time.Minute
	}
	if opts.UserAgent == "" {
		opts.UserAgent = "uprox"
	}
	dialer := &net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,
		Control:   newGuard(opts.BlockPrivate).control,
	}
	transport := &http.Transport{
		// Proxy stays nil: an HTTP_PROXY variable would redirect provider keys
		// and bypass the address guard.
		DialContext:           dialer.DialContext,
		ForceAttemptHTTP2:     true,
		HTTP2:                 &http.HTTP2Config{SendPingTimeout: 30 * time.Second, PingTimeout: 15 * time.Second},
		TLSClientConfig:       &tls.Config{MinVersion: tls.VersionTLS12},
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: opts.HeaderTimeout,
		MaxIdleConns:          2048,
		MaxIdleConnsPerHost:   512,
		IdleConnTimeout:       90 * time.Second,
		// Bodies pass through byte for byte, and a compressed stream would be
		// held back until a block is full.
		DisableCompression:     true,
		MaxResponseHeaderBytes: 256 << 10,
	}
	return &Client{
		http: &http.Client{
			Transport: transport,
			// Following a redirect would send the provider key to another host.
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		idle:      opts.IdleTimeout,
		userAgent: opts.UserAgent,
	}
}

// Do sends the request. The body of the response fails with ErrIdle when the
// provider goes silent.
func (c *Client) Do(req *http.Request) (*http.Response, error) {
	ctx, cancel := context.WithCancelCause(req.Context())
	out := req.WithContext(ctx)
	out.Header = req.Header.Clone()
	out.Header.Set("User-Agent", c.userAgent)
	resp, err := c.http.Do(out)
	if err != nil {
		cancel(err)
		return nil, err
	}
	resp.Body = &idleBody{
		ctx: ctx, body: resp.Body, cancel: cancel, idle: c.idle,
		timer: time.AfterFunc(c.idle, func() { cancel(ErrIdle) }),
	}
	return resp, nil
}

// CloseIdleConnections drops pooled connections.
func (c *Client) CloseIdleConnections() { c.http.CloseIdleConnections() }

type idleBody struct {
	ctx    context.Context
	body   io.ReadCloser
	cancel context.CancelCauseFunc
	timer  *time.Timer
	idle   time.Duration
}

func (b *idleBody) Read(p []byte) (int, error) {
	// the time the reader spent elsewhere is not the provider's silence
	b.timer.Reset(b.idle)
	n, err := b.body.Read(p)
	if err != nil && !errors.Is(err, io.EOF) && errors.Is(context.Cause(b.ctx), ErrIdle) {
		err = ErrIdle
	}
	return n, err
}

func (b *idleBody) Close() error {
	b.timer.Stop()
	b.cancel(nil)
	return b.body.Close()
}
