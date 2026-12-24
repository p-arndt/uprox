package messages

import "github.com/p-arndt/uprox/gateway/internal/llm"

// wireUsage is the usage object. Anthropic's input_tokens leaves out the cache
// tokens, the canonical Input includes them.
type wireUsage struct {
	InputTokens   *int64         `json:"input_tokens,omitempty"`
	CacheCreation *int64         `json:"cache_creation_input_tokens,omitempty"`
	CacheRead     *int64         `json:"cache_read_input_tokens,omitempty"`
	OutputTokens  *int64         `json:"output_tokens,omitempty"`
	OutputDetails *outputDetails `json:"output_tokens_details,omitempty"`
	CacheDetail   *cacheDetail   `json:"cache_creation,omitempty"`
}

// cacheDetail splits the cache writes by how long they are kept.
type cacheDetail struct {
	FiveMinutes int64 `json:"ephemeral_5m_input_tokens"`
	OneHour     int64 `json:"ephemeral_1h_input_tokens"`
}

type outputDetails struct {
	ThinkingTokens int64 `json:"thinking_tokens"`
}

// merge takes over every figure next reports. Stream counts are cumulative, so a
// later figure replaces an earlier one.
func (u *wireUsage) merge(next *wireUsage) {
	if next == nil {
		return
	}
	for _, f := range []struct{ dst, src **int64 }{
		{&u.InputTokens, &next.InputTokens},
		{&u.CacheCreation, &next.CacheCreation},
		{&u.CacheRead, &next.CacheRead},
		{&u.OutputTokens, &next.OutputTokens},
	} {
		if *f.src != nil {
			*f.dst = *f.src
		}
	}
	if next.OutputDetails != nil {
		u.OutputDetails = next.OutputDetails
	}
	if next.CacheDetail != nil {
		u.CacheDetail = next.CacheDetail
	}
}

func (u *wireUsage) canonical() llm.Usage {
	if u == nil {
		return llm.Usage{}
	}
	count := func(p *int64) int64 {
		if p == nil {
			return 0
		}
		return max(*p, 0)
	}
	out := llm.Usage{
		CacheRead:  count(u.CacheRead),
		CacheWrite: count(u.CacheCreation),
		Output:     count(u.OutputTokens),
	}
	out.Input = count(u.InputTokens) + out.CacheRead + out.CacheWrite
	if u.CacheDetail != nil {
		out.CacheWriteLong = min(max(u.CacheDetail.OneHour, 0), out.CacheWrite)
	}
	if u.OutputDetails != nil {
		out.Reasoning = max(u.OutputDetails.ThinkingTokens, 0)
	}
	return out
}

func usageFrom(u llm.Usage) *wireUsage {
	input := max(u.Input-u.CacheRead-u.CacheWrite, 0)
	out := &wireUsage{
		InputTokens:   &input,
		CacheCreation: &u.CacheWrite,
		CacheRead:     &u.CacheRead,
		OutputTokens:  &u.Output,
	}
	if u.CacheWrite > 0 {
		long := min(max(u.CacheWriteLong, 0), u.CacheWrite)
		out.CacheDetail = &cacheDetail{FiveMinutes: u.CacheWrite - long, OneHour: long}
	}
	if u.Reasoning > 0 {
		out.OutputDetails = &outputDetails{ThinkingTokens: u.Reasoning}
	}
	return out
}
