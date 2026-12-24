package httpapi

import (
	"net/http"
	"net/netip"
	"slices"
	"strings"
)

// tokenFrom reads the uprox token. The query string is never looked at, because
// addresses end up in proxy logs.
func tokenFrom(h http.Header) string {
	if scheme, token, ok := strings.Cut(h.Get("Authorization"), " "); ok && strings.EqualFold(scheme, "Bearer") {
		if token = strings.TrimSpace(token); token != "" {
			return token
		}
	}
	for _, name := range []string{"X-Api-Key", "X-Goog-Api-Key"} {
		if token := strings.TrimSpace(h.Get(name)); token != "" {
			return token
		}
	}
	return ""
}

// clientIP walks X-Forwarded-For from the nearest hop outwards and stops at the
// first address that is not a trusted proxy. Everything further left was written
// by that address and proves nothing.
func clientIP(r *http.Request, trusted []netip.Prefix) string {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return ""
	}
	current := peer.Addr().Unmap()
	isProxy := func(a netip.Addr) bool {
		return slices.ContainsFunc(trusted, func(p netip.Prefix) bool { return p.Contains(a) })
	}
	hops := strings.Split(strings.Join(r.Header.Values("X-Forwarded-For"), ","), ",")
	for _, hop := range slices.Backward(hops) {
		if !isProxy(current) {
			break
		}
		next, err := netip.ParseAddr(strings.TrimSpace(hop))
		if err != nil {
			break
		}
		current = next.Unmap()
	}
	return current.WithZone("").String()
}
