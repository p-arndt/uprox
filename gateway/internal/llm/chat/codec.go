// Package chat translates the OpenAI Chat Completions format to and from the
// canonical form. It serves clients of /v1/chat/completions and the many
// providers that only speak this format.
package chat

import (
	"crypto/rand"
	"encoding/hex"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Codec is the Chat Completions codec. It is stateless.
type Codec struct{}

var (
	_ llm.ClientCodec   = Codec{}
	_ llm.UpstreamCodec = Codec{}
)

func newID(prefix string) string {
	var b [16]byte
	_, _ = rand.Read(b[:]) // never fails since Go 1.24
	return prefix + hex.EncodeToString(b[:])
}
