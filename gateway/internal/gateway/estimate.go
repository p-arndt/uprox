package gateway

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
)

const (
	// Inline media is far larger than the tokens it costs: a screenshot of a
	// megabyte is billed like a few pages of text. Counting it as text would
	// block small budgets after one picture.
	minMediaRun   = 8 << 10
	mediaDiscount = 8

	// maxPlausibleOutput caps absurd limits before they are multiplied.
	maxPlausibleOutput = 10_000_000
)

// promptSize is the size of a request body for estimates, with long base64 runs
// discounted.
func promptSize(body []byte) int {
	total, run := 0, 0
	flush := func() {
		if run >= minMediaRun {
			run /= mediaDiscount
		}
		total += run
		run = 0
	}
	for _, b := range body {
		if isBase64(b) {
			run++
			continue
		}
		flush()
		total++
	}
	flush()
	return total
}

func isBase64(b byte) bool {
	return b >= 'a' && b <= 'z' || b >= 'A' && b <= 'Z' || b >= '0' && b <= '9' ||
		b == '+' || b == '/' || b == '-' || b == '_'
}

// outputLimit reads how many tokens the answer may have, over all choices; zero
// when the request does not say.
func outputLimit(format llm.Format, doc *rawjson.Object) int {
	limit, choices := 0, 1
	switch format {
	case llm.FormatResponses:
		limit = integer(doc, "max_output_tokens")
	case llm.FormatMessages:
		limit = integer(doc, "max_tokens")
	case llm.FormatChat:
		limit = max(integer(doc, "max_completion_tokens"), integer(doc, "max_tokens"))
		choices = integer(doc, "n")
	case llm.FormatGemini:
		if config := child(doc, "generationConfig"); config != nil {
			limit, choices = integer(config, "maxOutputTokens"), integer(config, "candidateCount")
		}
	}
	return limit * min(max(choices, 1), 128)
}

func integer(doc *rawjson.Object, key string) int {
	raw, ok := doc.Get(key)
	var v float64
	if !ok || json.Unmarshal(raw, &v) != nil || v <= 0 {
		return 0
	}
	return int(min(v, maxPlausibleOutput))
}

func child(doc *rawjson.Object, key string) *rawjson.Object {
	raw, ok := doc.Get(key)
	if !ok {
		return nil
	}
	o, err := rawjson.Parse(raw)
	if err != nil {
		return nil
	}
	return o
}

func readUsage(format llm.Format, body []byte) (usage.Report, bool) {
	if format == llm.FormatGemini {
		u, ok := gemini.NativeUsage(body)
		return usage.Single(u), ok
	}
	return usage.FromBody(body)
}
