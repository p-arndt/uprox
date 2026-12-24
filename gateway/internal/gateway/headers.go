package gateway

import (
	"net/http"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Response headers the gateway adds.
const (
	HeaderDropped = "X-Uprox-Dropped-Params"
	HeaderCache   = "X-Uprox-Cache"
)

// clientHeaders returns the client headers a connection understands. Everything
// else, above all the credentials, stays here.
func clientHeaders(c *call, conn *domain.Connection) http.Header {
	var names []string
	switch conn.Provider {
	case domain.ProviderAnthropic:
		if c.Format == llm.FormatMessages {
			names = []string{"Anthropic-Version", "Anthropic-Beta"}
		}
	case domain.ProviderOpenAI, domain.ProviderAzure:
		if c.Format == llm.FormatResponses || c.Format == llm.FormatChat {
			names = []string{"Openai-Beta"}
		}
	default:
	}
	out := make(http.Header)
	for _, name := range names {
		if v := c.Header.Values(name); len(v) > 0 {
			out[name] = v
		}
	}
	return out
}

// replyHeaders returns the provider headers a client may see.
func replyHeaders(upstream http.Header) http.Header {
	out := make(http.Header)
	for name, values := range upstream {
		switch lower := strings.ToLower(name); {
		case lower == "content-type", lower == "retry-after", lower == "retry-after-ms", lower == "x-should-retry",
			lower == "request-id", lower == "x-request-id", lower == "apim-request-id",
			strings.HasPrefix(lower, "x-ratelimit-"), strings.HasPrefix(lower, "anthropic-ratelimit-"):
			out[name] = values
		}
	}
	return out
}

func isEventStream(h http.Header) bool {
	media, _, _ := strings.Cut(h.Get("Content-Type"), ";")
	return strings.EqualFold(strings.TrimSpace(media), "text/event-stream")
}
