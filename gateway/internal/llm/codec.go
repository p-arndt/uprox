package llm

import "github.com/p-arndt/uprox/gateway/internal/sse"

// The interfaces are split by role: a format spoken only by a provider (Gemini)
// implements UpstreamCodec, one spoken only by clients would implement
// ClientCodec. Implementations are stateless and safe for concurrent use; the
// stream values they return are not.

// ClientCodec translates between a client's wire format and the canonical form.
type ClientCodec interface {
	// DecodeRequest returns an *apierr.Error naming the field when the body is
	// malformed or uses a feature the canonical form cannot express.
	DecodeRequest(body []byte) (*Request, error)
	// EncodeResponse receives the original request because some formats echo it.
	EncodeResponse(req *Request, resp *Response) ([]byte, error)
	NewStreamEncoder(req *Request) StreamEncoder
}

// StreamEncoder turns canonical events into the client's events.
type StreamEncoder interface {
	Encode(ev Event) ([]sse.Event, error)
	// Close returns trailing events such as "[DONE]". It is called once, after
	// Finish or StreamError.
	Close() []sse.Event
}

// UpstreamCodec translates between the canonical form and a provider's format.
type UpstreamCodec interface {
	// EncodeRequest returns the names of hints it had to drop. A field that
	// changes the result and has no equivalent is an *apierr.Error instead.
	EncodeRequest(req *Request) (body []byte, dropped []string, err error)
	DecodeResponse(body []byte) (*Response, error)
	NewStreamDecoder() StreamDecoder
}

// StreamDecoder turns provider events into canonical events.
type StreamDecoder interface {
	Decode(ev sse.Event) ([]Event, error)
	// Close reports an error when the stream ended before the answer did.
	Close() ([]Event, error)
}
