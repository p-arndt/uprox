package upstream

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"sync/atomic"
	"testing"
	"time"
)

func TestGuard(t *testing.T) {
	t.Parallel()
	tests := []struct {
		addr          string
		open, private bool // allowed without and with BlockPrivate
	}{
		{"8.8.8.8", true, true},
		{"2606:4700::1", true, true},
		{"169.254.169.254", false, false},
		{"::ffff:169.254.169.254", false, false},
		{"64:ff9b::a9fe:a9fe", false, false},
		{"fe80::1%eth0", false, false},
		{"fd00:ec2::254", false, false},
		{"127.0.0.1", true, false},
		{"::1", true, false},
		{"::ffff:10.0.0.1", true, false},
		{"192.168.1.4", true, false},
		{"172.31.0.1", true, false},
		{"100.64.0.1", true, false},
		{"fd12::1", true, false},
		{"0.0.0.0", true, false},
		{"::", true, false},
	}
	for _, tt := range tests {
		addr := netip.MustParseAddr(tt.addr)
		if got := newGuard(false).allows(addr); got != tt.open {
			t.Errorf("%s allowed = %v", tt.addr, got)
		}
		if got := newGuard(true).allows(addr); got != tt.private {
			t.Errorf("%s allowed with BlockPrivate = %v", tt.addr, got)
		}
	}
}

func get(t *testing.T, c *Client, url string) (*http.Response, error) {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, url, nil)
	if err != nil {
		t.Fatal(err)
	}
	return c.Do(req)
}

func TestBlockPrivateRefusesNames(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.NotFoundHandler())
	defer srv.Close()
	port := netip.MustParseAddrPort(srv.Listener.Addr().String()).Port()
	if _, err := get(t, New(Options{BlockPrivate: true}), "http://"+netip.AddrPortFrom(netip.MustParseAddr("127.0.0.1"), port).String()); !errors.Is(err, ErrBlockedAddress) {
		t.Errorf("literal address: %v", err)
	}
	if _, err := get(t, New(Options{BlockPrivate: true}), "http://localhost:1"); !errors.Is(err, ErrBlockedAddress) {
		t.Errorf("name that resolves to loopback: %v", err)
	}
}

func TestRedirectIsNotFollowed(t *testing.T) {
	t.Parallel()
	var hits atomic.Int32
	other := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits.Add(1) }))
	defer other.Close()
	srv := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusTemporaryRedirect))
	defer srv.Close()
	resp, err := get(t, New(Options{}), srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusTemporaryRedirect || hits.Load() != 0 {
		t.Errorf("status %d, %d hits on the other host", resp.StatusCode, hits.Load())
	}
}

func TestSilentBodyFails(t *testing.T) {
	t.Parallel()
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, "partial")
		_ = http.NewResponseController(w).Flush()
		<-release
	}))
	defer srv.Close()
	defer close(release)
	resp, err := get(t, New(Options{IdleTimeout: 50 * time.Millisecond}), srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	got, err := io.ReadAll(resp.Body)
	if string(got) != "partial" || !errors.Is(err, ErrIdle) {
		t.Errorf("got %q, %v", got, err)
	}
}
