package domain

import (
	"fmt"
	"math"
	"strconv"
	"strings"
)

// USD is an amount in billionths of a dollar. Integers keep budget sums exact;
// floats would drift over millions of small requests.
type USD int64

// Dollar is one US dollar.
const Dollar USD = 1_000_000_000

// USDFromFloat rounds to the nearest billionth of a dollar.
func USDFromFloat(v float64) USD { return USD(math.Round(v * float64(Dollar))) }

// Float64 converts to dollars for display and JSON.
func (u USD) Float64() float64 { return float64(u) / float64(Dollar) }

// String renders the exact decimal value, as Postgres numeric accepts it.
func (u USD) String() string {
	sign := ""
	v := int64(u)
	if v < 0 {
		sign, v = "-", -v
	}
	return fmt.Sprintf("%s%d.%09d", sign, v/int64(Dollar), v%int64(Dollar))
}

// ParseUSD reads a plain decimal such as "12.5". Digits beyond a billionth are cut.
func ParseUSD(s string) (USD, error) {
	negative := strings.HasPrefix(s, "-")
	whole, frac, _ := strings.Cut(strings.TrimPrefix(s, "-"), ".")
	if len(frac) > 9 {
		frac = frac[:9]
	}
	frac += strings.Repeat("0", 9-len(frac))
	w, err := strconv.ParseUint(whole, 10, 63)
	if err != nil {
		return 0, fmt.Errorf("parse usd %q: %w", s, err)
	}
	f, err := strconv.ParseUint(frac, 10, 63)
	if err != nil {
		return 0, fmt.Errorf("parse usd %q: %w", s, err)
	}
	if w > math.MaxInt64/uint64(Dollar)-1 {
		return 0, fmt.Errorf("parse usd %q: out of range", s)
	}
	v := USD(w*uint64(Dollar) + f) //nolint:gosec // bounded by the check above
	if negative {
		v = -v
	}
	return v, nil
}
