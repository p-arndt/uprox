package messages

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func TestCapabilitiesOf(t *testing.T) {
	t.Parallel()
	tests := []struct {
		model string
		want  capabilities
	}{
		{"claude-opus-5", defaultOn},
		{"claude-opus-5-6", newest},
		{"anthropic.claude-opus-4-7", adaptiveOpt},
		{"global.anthropic.claude-sonnet-4-6", bothStyles},
		{"claude-haiku-4-5-20251001", budgetOnly},
		{"claude-3-5-sonnet-20241022", budgetOnly},
		{"claude-opus-4-20250514", budgetOnly},
		{"claude-opus-5-9", newest},
		{"claude-something-7", newest},
	}
	for _, tt := range tests {
		t.Run(tt.model, func(t *testing.T) {
			t.Parallel()
			if got := capabilitiesOf(tt.model); got != tt.want {
				t.Errorf("capabilities = %+v, want %+v", got, tt.want)
			}
		})
	}
}

func TestEffortClamp(t *testing.T) {
	t.Parallel()
	tests := []struct {
		support  effortSupport
		in, want llm.Effort
	}{
		{effortAll, llm.EffortMinimal, llm.EffortLow},
		{effortAll, llm.EffortXHigh, llm.EffortXHigh},
		{effortNoXHigh, llm.EffortXHigh, llm.EffortHigh},
		{effortNoXHigh, llm.EffortMax, llm.EffortMax},
		{effortUpToHigh, llm.EffortMax, llm.EffortHigh},
		{effortAbsent, llm.EffortHigh, ""},
	}
	for _, tt := range tests {
		if got := tt.support.clamp(tt.in); got != tt.want {
			t.Errorf("clamp(%d, %q) = %q, want %q", tt.support, tt.in, got, tt.want)
		}
	}
}
