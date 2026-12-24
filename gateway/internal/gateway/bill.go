package gateway

import (
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
)

const (
	// maxBilledInput and maxBilledOutput bound what one answer can cost. A
	// provider reports its own usage, and a hostile one could otherwise use up
	// the budget of the whole organization at once.
	maxBilledInput  = 10_000_000
	maxBilledOutput = 1_000_000

	// bytesPerToken is below the usual four, so that estimates err upwards.
	bytesPerToken = 3
)

// delivery is what is known about an answer besides its reported usage.
type delivery struct {
	text int // bytes of generated text
	// cut is true when the answer broke off, so that the provider may have done
	// more than was seen.
	cut bool
}

func tokensOf(bytes int) int64 { return int64((max(bytes, 0) + bytesPerToken - 1) / bytesPerToken) }

// billable reports whether a cost can be worked out at all.
func (a *attempt) billable() bool {
	return a.priced && a.plan != nil && !a.plan.unbilled && !a.plan.unmetered
}

// bill prices an answer. final is false while the reported figures may still
// have grown.
func (a *attempt) bill(o *outcome, r usage.Report, known, final bool, d delivery) {
	if known {
		r, o.capped = capReport(r)
		o.usage = r.Total
	}
	if !a.billable() {
		return
	}
	if !known || r.Total.Input == nil {
		a.charge(o, a.guess(d))
		return
	}
	exact := true
	if !final {
		// The figures so far undercount the output, and the client chooses when
		// to break off.
		if seen := tokensOf(d.text); r.Total.Output == nil || *r.Total.Output < seen {
			r.Total.Output, r.Parts, exact = &seen, nil, false
		}
	}
	cost, tier, matched := a.cost(r)
	o.cost, o.tier = &cost, tier
	if !exact || !matched {
		o.note(costEstimated)
	}
}

const costEstimated = "cost estimated"

// charge records a cost that is not based on reported usage.
func (a *attempt) charge(o *outcome, amount domain.USD) {
	if a.billable() {
		o.cost = &amount
		o.note(costEstimated)
	}
}

// guess prices an answer without usage by its prompt and the text that arrived.
// Without it, leaving before the last event would be free.
func (a *attempt) guess(d delivery) domain.USD {
	input, output := tokensOf(a.plan.promptBytes), tokensOf(d.text)
	amount, _, _ := pricing.Cost(a.price, domain.Usage{Input: &input, Output: &output})
	if a.plan.media || d.cut && a.budgeted {
		// Pictures are not text, and reasoning may be billed without being shown.
		return max(amount, a.estimate)
	}
	return amount
}

// cost adds up the calls behind an answer. matched is false when the model of a
// part is not known for certain.
func (a *attempt) cost(r usage.Report) (total domain.USD, tier domain.ContextTier, matched bool) {
	parts := r.Parts
	if len(parts) == 0 {
		parts = []usage.Part{{Usage: r.Total}}
	}
	matched = true
	for _, part := range parts {
		price, ok := a.priceOf(part)
		matched = matched && ok
		cost, partTier, _ := pricing.Cost(price, part.Usage)
		if part.Model == "" && !part.Image {
			for _, other := range a.plan.nested {
				if dearer, _, _ := pricing.Cost(a.nestedPrice(other), part.Usage); other.alternate && dearer > cost {
					cost, matched = dearer, false
				}
			}
		}
		if tier != domain.TierLong {
			tier = partTier
		}
		total = addUSD(total, cost)
	}
	return total, tier, matched
}

func addUSD(a, b domain.USD) domain.USD {
	if sum := a + b; sum >= a {
		return sum
	}
	return 1<<63 - 1
}

// priceOf returns the card of the model behind a part, or that of the requested
// model when the part's own is not known.
func (a *attempt) priceOf(part usage.Part) (domain.Price, bool) {
	name := part.Model
	if part.Image {
		for _, n := range a.plan.nested {
			if n.image {
				name = n.model
			}
		}
	} else if name == "" {
		return a.price, true
	}
	if price, ok := pricing.Lookup(a.prices, name); ok && name != "" {
		return price, true
	}
	return a.price, false
}

func (a *attempt) nestedPrice(n nestedModel) domain.Price {
	price, _ := pricing.Lookup(a.prices, n.model)
	return price
}

// reservation is the amount to set aside. Every model that the request names may
// run, each on the whole prompt.
func (a *attempt) reservation() domain.USD {
	if !a.priced {
		return 0
	}
	total := pricing.Estimate(a.price, a.plan.promptBytes, a.plan.maxOutput)
	for _, n := range a.plan.nested {
		total = addUSD(total, pricing.Estimate(a.nestedPrice(n), a.plan.promptBytes, 0))
	}
	return total
}

// capReport bounds the usage of one answer over all its parts.
func capReport(r usage.Report) (usage.Report, bool) {
	input, output := int64(maxBilledInput), int64(maxBilledOutput)
	if len(r.Parts) == 0 {
		var capped bool
		r.Total, capped = capUsage(r.Total, &input, &output)
		return r, capped
	}
	capped := false
	parts := make([]usage.Part, len(r.Parts))
	for i, part := range r.Parts {
		var cut bool
		part.Usage, cut = capUsage(part.Usage, &input, &output)
		parts[i], capped = part, capped || cut
	}
	if !capped {
		return r, false
	}
	return usage.Combine(parts), true
}

// capUsage takes the usage out of what is left. Cache tokens are part of the
// input, so they cannot exceed it.
func capUsage(u domain.Usage, input, output *int64) (domain.Usage, bool) {
	capped := false
	limit := func(v **int64, most int64) int64 {
		if *v == nil {
			return 0
		}
		if **v > most {
			capped = true
			*v = &most
		}
		return **v
	}
	in := limit(&u.Input, *input)
	*input -= in
	*output -= limit(&u.Output, *output)
	read := limit(&u.CacheRead, in)
	written := limit(&u.CacheWrite, in-read)
	limit(&u.CacheWriteLong, written)
	return u, capped
}
