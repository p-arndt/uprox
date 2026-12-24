// Package responses translates the OpenAI Responses format to and from the
// canonical form. Translation is stateless: nothing that relies on a stored
// response is accepted or requested.
package responses

import (
	"crypto/rand"
	"encoding/hex"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Codec is the Responses codec. It is stateless.
type Codec struct{}

// LocalStop reports that this format has no stop sequences, so the gateway has
// to cut answers itself (see package stopseq).
func (Codec) LocalStop() bool { return true }

var (
	_ llm.ClientCodec   = Codec{}
	_ llm.UpstreamCodec = Codec{}
)

const encryptedContent = "reasoning.encrypted_content"

func newID(prefix string) string {
	var b [16]byte
	_, _ = rand.Read(b[:]) // never fails since Go 1.24
	return prefix + hex.EncodeToString(b[:])
}

// keepID keeps a provider's id when it already has the expected shape.
func keepID(id, prefix string) string {
	if strings.HasPrefix(id, prefix) {
		return id
	}
	return newID(prefix)
}
