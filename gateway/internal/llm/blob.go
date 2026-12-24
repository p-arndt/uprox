package llm

import (
	"encoding/base64"
	"encoding/json"
	"strings"
)

// Blob is opaque reasoning state that only its origin can read back: an
// Anthropic signature, OpenAI encrypted content or a Gemini thought signature.
type Blob struct {
	Origin Format `json:"o"`
	// Kind separates blob types of one origin, e.g. "redacted".
	Kind string `json:"k,omitempty"`
	Data string `json:"d"`
}

const blobPrefix = "uprox1."

// Wrap encodes the blob as a string that fits in another format's opaque field.
// It is a tag, not a protection: the origin verifies its own data.
func (b *Blob) Wrap() string {
	raw, _ := json.Marshal(b) // cannot fail: only string fields
	return blobPrefix + base64.RawURLEncoding.EncodeToString(raw)
}

// UnwrapBlob reads a string made by Wrap. Any other string is native state of
// the format it arrived in.
func UnwrapBlob(s string, native Format) *Blob {
	if s == "" {
		return nil
	}
	if enc, ok := strings.CutPrefix(s, blobPrefix); ok {
		if raw, err := base64.RawURLEncoding.DecodeString(enc); err == nil {
			var b Blob
			if json.Unmarshal(raw, &b) == nil && b.Origin != "" {
				return &b
			}
		}
	}
	return &Blob{Origin: native, Data: s}
}

// For returns the blob's data when format can read it, else false.
func (b *Blob) For(format Format) (string, bool) {
	if b == nil || b.Origin != format {
		return "", false
	}
	return b.Data, true
}
