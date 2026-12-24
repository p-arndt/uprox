package upstream

import (
	"errors"
	"fmt"
	"net/netip"
	"syscall"
)

// ErrBlockedAddress reports a provider address the gateway refuses to contact.
var ErrBlockedAddress = errors.New("upstream address is not allowed")

// guard refuses addresses at connect time, after name resolution, so a DNS name
// that points inwards (or changes its answer) is caught as well.
type guard struct {
	metadata []netip.Prefix
	private  []netip.Prefix
}

func newGuard(blockPrivate bool) *guard {
	g := &guard{metadata: prefixes(
		"169.254.0.0/16", "fe80::/10", // link-local, home of the cloud metadata services
		"fd00:ec2::254/128", "fd20:ce::254/128", "100.100.100.200/32", // metadata outside link-local
	)}
	if blockPrivate {
		g.private = prefixes(
			"0.0.0.0/8", "::/128", "127.0.0.0/8", "::1/128",
			"10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7",
		)
	}
	return g
}

func prefixes(list ...string) []netip.Prefix {
	out := make([]netip.Prefix, len(list))
	for i, p := range list {
		out[i] = netip.MustParsePrefix(p)
	}
	return out
}

func (g *guard) control(_, address string, _ syscall.RawConn) error {
	target, err := netip.ParseAddrPort(address)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBlockedAddress, err)
	}
	if !g.allows(target.Addr()) {
		return ErrBlockedAddress
	}
	return nil
}

func (g *guard) allows(addr netip.Addr) bool {
	addr = embedded(addr.WithZone("").Unmap())
	for _, list := range [][]netip.Prefix{g.metadata, g.private} {
		for _, p := range list {
			if p.Contains(addr) {
				return false
			}
		}
	}
	return true
}

// embedded returns the IPv4 address inside a NAT64 address, which would
// otherwise reach a blocked host by another name.
func embedded(addr netip.Addr) netip.Addr {
	if !netip.MustParsePrefix("64:ff9b::/96").Contains(addr) {
		return addr
	}
	raw := addr.As16()
	return netip.AddrFrom4([4]byte(raw[12:]))
}
