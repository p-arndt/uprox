package pricing_test

import (
	"math"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
)

func TestLookup(t *testing.T) {
	t.Parallel()
	prices := map[string]domain.Price{"gpt-5.4": {Input: 1}, "gpt-5.4-mini": {Input: 2}}
	for model, want := range map[string]float64{"GPT-5.4": 1, "gpt-5.4-mini-2026": 2, "gpt-5.4-x": 1} {
		if p, ok := pricing.Lookup(prices, model); !ok || p.Input != want {
			t.Errorf("Lookup(%q) = %v, %v", model, p.Input, ok)
		}
	}
	if _, ok := pricing.Lookup(prices, "claude"); ok {
		t.Error("unknown model priced")
	}
}

func TestCost(t *testing.T) {
	t.Parallel()
	base := domain.Price{Input: 2, Output: 10}
	long := domain.Price{Input: 2, Output: 10, CacheRead: new(0.5), LongInput: new(4.0), LongOutput: new(15.0)}
	custom := long
	custom.LongMinPromptTokens = 100
	usage := func(in, out, read, write int64) domain.Usage {
		return domain.Usage{Input: &in, Output: &out, CacheRead: &read, CacheWrite: &write}
	}
	tests := []struct {
		name  string
		price domain.Price
		usage domain.Usage
		want  domain.USD
		tier  domain.ContextTier
	}{
		{"plain", base, usage(1000, 100, 0, 0), 3_000_000, domain.TierStandard},
		// 500*2 + 400*0.2 + 100*2.5
		{"cache fallbacks", base, usage(1000, 0, 400, 100), 1_330_000, domain.TierStandard},
		{"below threshold", long, usage(271_999, 0, 0, 0), 543_998_000, domain.TierStandard},
		{"at threshold", long, usage(272_000, 10, 0, 0), 1_088_150_000, domain.TierLong},
		// the standard cache rate must not leak into the long card
		{"long cache fallback", long, usage(272_000, 0, 272_000, 0), 108_800_000, domain.TierLong},
		{"own threshold", custom, usage(100, 0, 0, 0), 400_000, domain.TierLong},
		{"cache exceeds input", base, usage(10, 0, 100, 0), 20_000, domain.TierStandard},
		{"negative", base, usage(-5, -5, -5, -5), 0, domain.TierStandard},
		{"huge", base, usage(math.MaxInt64, math.MaxInt64, 0, 0), math.MaxInt64, domain.TierStandard},
		{"rounds once", domain.Price{Input: 0.0004}, usage(3, 0, 0, 0), 1, domain.TierStandard},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, tier, ok := pricing.Cost(tt.price, tt.usage)
			if !ok || got != tt.want || tier != tt.tier {
				t.Errorf("Cost = %d %s %v, want %d %s", got, tier, ok, tt.want, tt.tier)
			}
		})
	}
	writes := func(price domain.Price, in, write, long int64, want domain.USD) {
		t.Helper()
		u := usage(in, 0, 0, write)
		u.CacheWriteLong = &long
		if got, _, _ := pricing.Cost(price, u); got != want {
			t.Errorf("Cost(in=%d write=%d long=%d) = %d, want %d", in, write, long, got, want)
		}
	}
	// 600*2 + 300*2.5 + 100*4
	writes(base, 1000, 400, 100, 2_350_000)
	// an explicit write rate applies to the short part only
	writes(domain.Price{Input: 2, CacheWrite: new(3.0)}, 100, 100, 50, 350_000)
	// the long card's input rate doubles
	writes(long, 272_000, 272_000, 272_000, 2_176_000_000)
	writes(base, 100, 10, 1000, 220_000)
	writes(base, 100, 10, -1000, 205_000)
	writes(base, 0, 0, 1000, 0)
	if _, _, ok := pricing.Cost(base, domain.Usage{}); ok {
		t.Error("unreported usage priced")
	}
}

func TestEstimate(t *testing.T) {
	t.Parallel()
	p := domain.Price{Input: 2, Output: 10, MaxOutputTokens: 1000}
	// 100 tokens at the 2.5 write rate plus the output cap
	const want = 250_000 + 10_000_000
	for _, maxOut := range []int{0, 1000, 5000} {
		if got := pricing.Estimate(p, 300, maxOut); got != want {
			t.Errorf("Estimate(maxOut=%d) = %d", maxOut, got)
		}
	}
	if got := pricing.Estimate(p, -1, 10); got != 100_000 {
		t.Errorf("negative bytes: %d", got)
	}
}
