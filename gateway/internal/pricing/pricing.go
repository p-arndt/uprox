// Package pricing finds the rate card of a model and turns token usage into
// money.
package pricing

import (
	"math"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

const (
	// defaultLongThreshold is the inclusive prompt size of the long card.
	defaultLongThreshold = 272_000

	// Fallbacks for unset cache rates, as multiples of the input rate.
	cacheReadFallback  = 0.1
	cacheWriteFallback = 1.25
	// Anthropic bills one-hour cache writes at this multiple of the input rate;
	// rate cards have no column for it.
	cacheWriteLongFactor = 2

	// A dollar per million tokens is this many billionths per token.
	billionthsPerTokenRate = float64(domain.Dollar) / 1_000_000

	// bytesPerToken is below the usual four so that estimates err upwards.
	bytesPerToken = 3
	// assumedOutputTokens stands in when a request states no output limit.
	assumedOutputTokens = 4096
)

// Lookup returns the card for a model: the exact key, else the longest key the
// name starts with. Keys are lower-case; the name is matched case-insensitively.
func Lookup(prices map[string]domain.Price, model string) (domain.Price, bool) {
	name := strings.ToLower(model)
	if p, ok := prices[name]; ok {
		return p, true
	}
	best := ""
	for key := range prices {
		if len(key) > len(best) && strings.HasPrefix(name, key) {
			best = key
		}
	}
	if best == "" {
		return domain.Price{}, false
	}
	return prices[best], true
}

type rates struct{ input, output, cacheRead, cacheWrite float64 }

func or(v *float64, fallback float64) float64 {
	if v != nil {
		return *v
	}
	return fallback
}

// card picks the rate card for a prompt size. A long prompt bills the whole
// request, output included, at the long rates.
func card(p domain.Price, promptTokens int64) (rates, domain.ContextTier) {
	threshold := int64(defaultLongThreshold)
	if p.LongMinPromptTokens > 0 {
		threshold = int64(p.LongMinPromptTokens)
	}
	input, output, read, write, tier := p.Input, p.Output, p.CacheRead, p.CacheWrite, domain.TierStandard
	if p.LongInput != nil && promptTokens >= threshold {
		input, output, tier = *p.LongInput, or(p.LongOutput, p.Output), domain.TierLong
		read, write = p.LongCacheRead, p.LongCacheWrite
	}
	return rates{
		input:      input,
		output:     output,
		cacheRead:  or(read, input*cacheReadFallback),
		cacheWrite: or(write, input*cacheWriteFallback),
	}, tier
}

// tokens reads an optional count; providers are untrusted, so negatives are zero.
func tokens(v *int64) int64 {
	if v == nil {
		return 0
	}
	return max(*v, 0)
}

// toUSD rounds a sum of billionths once and keeps it within the range of USD.
func toUSD(billionths float64) domain.USD {
	switch {
	case math.IsNaN(billionths) || billionths <= 0:
		return 0
	case billionths >= math.MaxInt64:
		return math.MaxInt64
	}
	return domain.USD(math.Round(billionths))
}

// Cost prices reported usage. ok is false when the provider did not report input
// tokens, because a price without them would be a guess.
func Cost(p domain.Price, u domain.Usage) (cost domain.USD, tier domain.ContextTier, ok bool) {
	if u.Input == nil {
		return 0, "", false
	}
	prompt, read, write := tokens(u.Input), tokens(u.CacheRead), tokens(u.CacheWrite)
	r, tier := card(p, prompt)
	// float arithmetic, so that absurd counts cannot overflow
	uncached := max(float64(prompt)-float64(read)-float64(write), 0)
	// a part larger than its whole must not turn the remainder negative
	long := min(tokens(u.CacheWriteLong), write)
	sum := uncached*r.input + float64(read)*r.cacheRead +
		float64(write-long)*r.cacheWrite + float64(long)*r.input*cacheWriteLongFactor +
		float64(tokens(u.Output))*r.output
	return toUSD(sum * billionthsPerTokenRate), tier, true
}

// Estimate is the amount to reserve before a call. It errs high: the whole
// prompt is billed at the dearer of the input and cache write rates, and the
// answer is assumed to use its full limit. Without a stated limit a typical
// answer size is assumed, so that small budgets stay usable.
func Estimate(p domain.Price, promptBytes, maxOutputTokens int) domain.USD {
	promptBytes = max(promptBytes, 0)
	prompt := promptBytes / bytesPerToken
	if promptBytes%bytesPerToken != 0 {
		prompt++
	}
	output := maxOutputTokens
	if output <= 0 {
		output = assumedOutputTokens
	}
	if p.MaxOutputTokens > 0 {
		output = min(output, p.MaxOutputTokens)
	}
	r, _ := card(p, int64(prompt))
	sum := float64(prompt)*max(r.input, r.cacheWrite) + float64(output)*r.output
	return toUSD(sum * billionthsPerTokenRate)
}
