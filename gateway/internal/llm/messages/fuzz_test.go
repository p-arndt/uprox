package messages_test

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

func FuzzDecodeRequest(f *testing.F) {
	f.Add([]byte(claudeCode))
	f.Add([]byte(`{"messages":[{"role":"user","content":[{}]}]}`))
	f.Fuzz(func(_ *testing.T, body []byte) {
		codec := messages.Codec{}
		req, err := codec.DecodeRequest(body)
		if err != nil {
			return
		}
		// Whatever was accepted must be safe to encode.
		_, _, _ = codec.EncodeRequest(req)
	})
}

func FuzzDecodeResponse(f *testing.F) {
	f.Add([]byte(`{"type":"message","content":[{"type":"tool_use"},{"type":"thinking"}],"usage":{"input_tokens":-1}}`))
	f.Fuzz(func(_ *testing.T, body []byte) {
		_, _ = messages.Codec{}.DecodeResponse(body)
	})
}

func FuzzStreamDecoder(f *testing.F) {
	for _, line := range upstream {
		f.Add([]byte(line), []byte(upstream[1]))
	}
	f.Fuzz(func(_ *testing.T, first, second []byte) {
		d := messages.Codec{}.NewStreamDecoder()
		_, _ = d.Decode(sse.Event{Data: first})
		_, _ = d.Decode(sse.Event{Data: second})
		_, _ = d.Close()
	})
}
