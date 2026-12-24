package usage

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// maxIterations bounds the entries that are read from one answer.
const maxIterations = 1000

// iteration is one entry of Anthropic's usage.iterations.
type iteration struct {
	Type  string `json:"type"`
	Model string `json:"model"`
	wire
}

// report reads the figures of one usage object. Anthropic's top-level counts
// leave out the tokens of advisors, of declined attempts and of compaction, all
// of which are billed; the iterations list every call.
func (w *wire) report() (Report, bool) {
	total, ok := w.normalize()
	r := Report{Total: total}
	var iterations []iteration
	if !ok || len(w.Iterations) == 0 || json.Unmarshal(w.Iterations, &iterations) != nil ||
		len(iterations) == 0 || len(iterations) > maxIterations {
		return r, ok
	}
	parts := make([]Part, 0, len(iterations))
	for i := range iterations {
		u, ok := iterations[i].normalize()
		if !ok {
			continue
		}
		part := Part{Usage: u}
		// Only these two run on another model. The others may repeat the
		// requested model under its dated name.
		if t := iterations[i].Type; t == "advisor_message" || t == "fallback_message" {
			part.Model = iterations[i].Model
		}
		parts = append(parts, part)
	}
	combined := Combine(parts)
	// A list that covers less than the totals is not the whole bill.
	if value(combined.Total.Input) < value(total.Input) || value(combined.Total.Output) < value(total.Output) {
		return r, true
	}
	return combined, true
}

// Combine returns the report of an answer that consists of the parts.
func Combine(parts []Part) Report {
	r := Report{Parts: parts}
	for _, p := range parts {
		addUsage(&r.Total, p.Usage)
	}
	return r
}

// addImage adds the usage of the image model, which OpenAI reports apart.
func (r *Report) addImage(w *wire) {
	u, ok := w.normalize()
	if !ok || value(u.Input)+value(u.Output) == 0 {
		return
	}
	if len(r.Parts) == 0 {
		r.Parts = []Part{{Usage: r.Total}}
	}
	r.Parts = append(r.Parts, Part{Image: true, Usage: u})
	addUsage(&r.Total, u)
}

// addUsage never writes through the pointers it finds, which other values share.
func addUsage(to *domain.Usage, u domain.Usage) {
	for _, f := range []struct {
		to   **int64
		from *int64
	}{
		{&to.Input, u.Input},
		{&to.Output, u.Output},
		{&to.CacheRead, u.CacheRead},
		{&to.CacheWrite, u.CacheWrite},
		{&to.CacheWriteLong, u.CacheWriteLong},
	} {
		if f.from != nil {
			sum := value(*f.to) + *f.from
			*f.to = &sum
		}
	}
}
