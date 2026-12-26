// Package messages translates the Anthropic Messages API to and from the
// canonical form, for clients that speak it and for Anthropic as a provider.
package messages

import "github.com/p-arndt/uprox/gateway/internal/llm"

// Codec speaks the Anthropic Messages API. It is stateless.
type Codec struct{}

var (
	_ llm.ClientCodec   = Codec{}
	_ llm.UpstreamCodec = Codec{}
)

// PromptsForJSON reports that Anthropic has no JSON mode without a schema (see
// package jsonmode).
func (Codec) PromptsForJSON() bool { return true }

// NewStreamEncoder returns an encoder for one streamed answer.
func (Codec) NewStreamEncoder(req *llm.Request) llm.StreamEncoder {
	return &streamEncoder{model: req.Model}
}

// NewStreamDecoder returns a decoder for one streamed answer.
func (Codec) NewStreamDecoder() llm.StreamDecoder { return &streamDecoder{} }
