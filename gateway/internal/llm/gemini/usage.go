package gemini

import (
	"bytes"
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// maxTokenCount bounds provider figures so that sums cannot overflow.
const maxTokenCount = 1 << 40

// usageMetadata uses pointers to tell an omitted figure from a zero.
type usageMetadata struct {
	PromptTokenCount        *int64 `json:"promptTokenCount"`
	CachedContentTokenCount *int64 `json:"cachedContentTokenCount"`
	CandidatesTokenCount    *int64 `json:"candidatesTokenCount"`
	ThoughtsTokenCount      *int64 `json:"thoughtsTokenCount"`
	ToolUsePromptTokenCount *int64 `json:"toolUsePromptTokenCount"`
}

func count(v *int64) int64 {
	if v == nil {
		return 0
	}
	return min(max(*v, 0), maxTokenCount)
}

// canonical counts thoughts as output and tool-use prompts as input, which is
// how Gemini bills them. promptTokenCount already includes the cached tokens.
func (u *usageMetadata) canonical() llm.Usage {
	if u == nil {
		return llm.Usage{}
	}
	return llm.Usage{
		Input:     count(u.PromptTokenCount) + count(u.ToolUsePromptTokenCount),
		Output:    count(u.CandidatesTokenCount) + count(u.ThoughtsTokenCount),
		CacheRead: count(u.CachedContentTokenCount),
		Reasoning: count(u.ThoughtsTokenCount),
	}
}

// NativeUsage reads usageMetadata from a raw Gemini response, a stream chunk or
// the JSON array of a stream without alt=sse. It reports false when there is
// none.
func NativeUsage(body []byte) (domain.Usage, bool) {
	type envelope struct {
		UsageMetadata *usageMetadata `json:"usageMetadata"`
	}
	var chunks []envelope
	if trimmed := bytes.TrimSpace(body); bytes.HasPrefix(trimmed, []byte("[")) {
		if json.Unmarshal(trimmed, &chunks) != nil {
			return domain.Usage{}, false
		}
	} else {
		var one envelope
		if json.Unmarshal(trimmed, &one) != nil {
			return domain.Usage{}, false
		}
		chunks = []envelope{one}
	}
	// The figures are cumulative, so the last chunk that has them counts.
	for i := len(chunks) - 1; i >= 0; i-- {
		if u := chunks[i].UsageMetadata; u != nil {
			return u.domain(), true
		}
	}
	return domain.Usage{}, false
}

func (u *usageMetadata) domain() domain.Usage {
	total := u.canonical()
	var out domain.Usage
	if u.PromptTokenCount != nil {
		out.Input = &total.Input
	}
	if u.CandidatesTokenCount != nil || u.ThoughtsTokenCount != nil {
		out.Output = &total.Output
	}
	if u.CachedContentTokenCount != nil {
		out.CacheRead = &total.CacheRead
	}
	return out
}
