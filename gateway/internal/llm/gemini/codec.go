// Package gemini translates the canonical form to and from the native Gemini API
// (generateContent and streamGenerateContent?alt=sse) and maps OpenAI embeddings
// onto batchEmbedContents. Clients speaking Gemini are passed through elsewhere,
// so only the upstream side exists.
package gemini

import "github.com/p-arndt/uprox/gateway/internal/llm"

// Codec is the upstream codec of the Gemini API. It is stateless and safe for
// concurrent use.
type Codec struct{}

var _ llm.UpstreamCodec = Codec{}
