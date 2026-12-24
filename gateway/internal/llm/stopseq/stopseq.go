// Package stopseq enforces stop sequences for providers that cannot. The answer
// is cut before the first sequence; reasoning, refusals and tool arguments are
// not searched.
package stopseq

import (
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Local is implemented by upstream codecs whose format has no stop sequences,
// so that their answers have to be cut by the gateway.
type Local interface{ LocalStop() bool }

// Needed reports whether the answer to req from the given upstream codec has to
// pass through NewDecoder or Apply.
func Needed(codec llm.UpstreamCodec, req *llm.Request) bool {
	local, ok := codec.(Local)
	return ok && local.LocalStop() && slices.ContainsFunc(req.Stop, func(s string) bool { return s != "" })
}

// find returns the sequence that is completed first in text and where it
// starts, so that the result does not depend on how a stream was chunked. Of
// two that end together the longer one wins.
func find(text string, sequences []string) (start int, sequence string, ok bool) {
	end := 0
	for _, s := range sequences {
		i := strings.Index(text, s)
		if s == "" || i < 0 {
			continue
		}
		if e := i + len(s); !ok || e < end || (e == end && i < start) {
			start, end, sequence, ok = i, e, s, true
		}
	}
	return start, sequence, ok
}

// pending is the length of the longest end of text that could still grow into
// one of the sequences.
func pending(text string, sequences []string) int {
	longest := 0
	for _, s := range sequences {
		for n := min(len(s)-1, len(text)); n > longest; n-- {
			if strings.HasSuffix(text, s[:n]) {
				longest = n
				break
			}
		}
	}
	return longest
}

// Apply cuts a complete response before the first stop sequence and drops
// whatever the model produced after it.
func Apply(resp *llm.Response, sequences []string) {
	for i, item := range resp.Output {
		message, ok := item.(*llm.Message)
		if !ok {
			continue
		}
		for j, part := range message.Parts {
			if part.Kind != llm.PartText {
				continue
			}
			start, sequence, found := find(part.Text, sequences)
			if !found {
				continue
			}
			parts := slices.Clone(message.Parts[:j])
			if start > 0 {
				part.Text = part.Text[:start]
				parts = append(parts, part)
			}
			output := slices.Clone(resp.Output[:i])
			if len(parts) > 0 {
				output = append(output, &llm.Message{Role: message.Role, Parts: parts})
			}
			resp.Output, resp.Stop, resp.Sequence = output, llm.StopSequence, sequence
			return
		}
	}
}
