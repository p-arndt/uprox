// Package usage reads token usage out of provider answers that pass through the
// gateway untranslated.
package usage

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// Extract reads usage from one JSON document and reports whether it had any.
type Extract func(body []byte) (domain.Usage, bool)

// Report is what one answer says about its usage.
type Report struct {
	// Total covers everything that was billed, over all models.
	Total domain.Usage
	// Parts splits the total when it is not one call of the requested model.
	Parts []Part
}

// Part is the usage of one model call inside an answer.
type Part struct {
	// Model is empty for the model that was requested.
	Model string
	// Image marks the image model behind the image_generation tool, which the
	// answer does not name.
	Image bool
	Usage domain.Usage
}

// Single returns the report of an answer by the requested model alone.
func Single(u domain.Usage) Report { return Report{Total: u} }

// maxTokens bounds provider figures so that sums cannot overflow.
const maxTokens = 1 << 40

// count is a token figure. Providers are untrusted: a figure that is not a
// sensible number reads as "not reported" and does not hide the others.
type count struct{ v *int64 }

func (c *count) UnmarshalJSON(raw []byte) error {
	var f float64
	if string(raw) == "null" || json.Unmarshal(raw, &f) != nil || f < 0 {
		return nil //nolint:nilerr // an unusable figure must not fail the whole object
	}
	v := int64(min(f, maxTokens))
	c.v = &v
	return nil
}

func first(a, b count) *int64 {
	if a.v != nil {
		return a.v
	}
	return b.v
}

type details struct {
	Cached  count `json:"cached_tokens"`
	Written count `json:"cache_write_tokens"`
}

// wire spans the usage objects of Chat, Responses, Messages, embeddings, images
// and transcriptions.
type wire struct {
	Prompt        count    `json:"prompt_tokens"`
	Input         count    `json:"input_tokens"`
	Completion    count    `json:"completion_tokens"`
	Output        count    `json:"output_tokens"`
	PromptDetails *details `json:"prompt_tokens_details"`
	InputDetails  *details `json:"input_tokens_details"`
	CacheRead     count    `json:"cache_read_input_tokens"`
	CacheCreation count    `json:"cache_creation_input_tokens"`
	// CacheLifetimes splits CacheCreation by how long the entries are kept.
	CacheLifetimes *struct {
		Hour count `json:"ephemeral_1h_input_tokens"`
	} `json:"cache_creation"`
	Iterations json.RawMessage `json:"iterations"`
}

// normalize resolves the main difference between the providers: OpenAI counts
// cache tokens inside the input, Anthropic next to it.
func (w *wire) normalize() (domain.Usage, bool) {
	u := domain.Usage{Input: first(w.Prompt, w.Input), Output: first(w.Completion, w.Output)}
	d := w.PromptDetails
	if d == nil {
		d = w.InputDetails
	}
	if d == nil {
		d = &details{}
	}
	u.CacheRead = first(d.Cached, w.CacheRead)
	u.CacheWrite = first(d.Written, w.CacheCreation)
	if w.CacheLifetimes != nil {
		u.CacheWriteLong = w.CacheLifetimes.Hour.v
	}
	included := d.Cached.v != nil || d.Written.v != nil
	if u.Input != nil && !included {
		total := *u.Input + value(u.CacheRead) + value(u.CacheWrite)
		u.Input = &total
	}
	return u, u != domain.Usage{}
}

func value(v *int64) int64 {
	if v == nil {
		return 0
	}
	return *v
}

// merge keeps the latest figure of each field.
func (w *wire) merge(next *wire) {
	for _, f := range []struct {
		to   *count
		from count
	}{
		{&w.Prompt, next.Prompt},
		{&w.Input, next.Input},
		{&w.Completion, next.Completion},
		{&w.Output, next.Output},
		{&w.CacheRead, next.CacheRead},
		{&w.CacheCreation, next.CacheCreation},
	} {
		if f.from.v != nil {
			*f.to = f.from
		}
	}
	if next.PromptDetails != nil {
		w.PromptDetails = next.PromptDetails
	}
	if next.InputDetails != nil {
		w.InputDetails = next.InputDetails
	}
	if next.CacheLifetimes != nil {
		w.CacheLifetimes = next.CacheLifetimes
	}
	if len(next.Iterations) > 0 {
		w.Iterations = next.Iterations
	}
}

// toolUsage is what an OpenAI response reports next to its own usage.
type toolUsage struct {
	Image *wire `json:"image_gen"`
}

// carrier is any document with usage in it.
type carrier struct {
	Usage *wire      `json:"usage"`
	Tools *toolUsage `json:"tool_usage"`
}

func (c *carrier) report() (Report, bool) {
	if c.Usage == nil {
		return Report{}, false
	}
	r, ok := c.Usage.report()
	if ok && c.Tools != nil && c.Tools.Image != nil {
		r.addImage(c.Tools.Image)
	}
	return r, ok
}

// FromBody reads the usage of a complete OpenAI or Anthropic answer.
func FromBody(body []byte) (Report, bool) {
	var doc carrier
	if json.Unmarshal(body, &doc) != nil {
		return Report{}, false
	}
	return doc.report()
}
