package usage

import (
	"bytes"
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Tap watches the events of one stream. The zero format reads the OpenAI shapes
// used outside text generation. It is not safe for concurrent use.
type Tap struct {
	format llm.Format
	gemini Extract
	wire   carrier
	native domain.Usage
	text   int

	seen   bool
	final  bool
	ended  bool
	failed bool
	// stopped is true once a Chat choice named its finish reason.
	stopped bool
}

// NewTap returns a tap for a stream in the given format. gemini reads native
// Gemini chunks.
func NewTap(format llm.Format, gemini Extract) *Tap { return &Tap{format: format, gemini: gemini} }

// Usage returns the figures seen so far and whether there were any.
func (t *Tap) Usage() (Report, bool) {
	if !t.seen {
		return Report{}, false
	}
	if t.format == llm.FormatGemini {
		return Single(t.native), true
	}
	return t.wire.report()
}

// Text returns how many bytes of generated text have passed.
func (t *Tap) Text() int { return t.text }

// Final reports whether the figures cover the whole answer.
func (t *Tap) Final() bool { return t.final }

// Ended reports whether the provider finished the answer. A stream that merely
// stops must not be cached.
func (t *Tap) Ended() bool { return t.ended }

// Complete is Ended for providers that keep to their protocol. Some servers with
// a Chat API leave out the closing "[DONE]", which clients do not mind.
func (t *Tap) Complete() bool { return t.ended || t.stopped }

// Failed reports whether the provider sent an error inside the stream.
func (t *Tap) Failed() bool { return t.failed }

// Observe reads one event's data.
func (t *Tap) Observe(data []byte) {
	data = bytes.TrimSpace(data)
	t.text += TextBytes(t.format, data)
	switch {
	case bytes.Equal(data, []byte("[DONE]")):
		t.ended = true
	case t.format == llm.FormatGemini:
		t.observeGemini(data)
	case relevant(data):
		t.observeTyped(data)
	}
}

// relevant skips the JSON parse for text deltas, which are nearly all events.
// It only filters: whatever it lets through is parsed properly.
func relevant(data []byte) bool {
	for _, needle := range []string{
		`"usage"`, `"error"`, `"finish_reason":"`, `"finish_reason": "`, "message_stop", "transcript.text.done",
		"response.completed", "response.incomplete", "response.failed", "image_generation.completed", "image_edit.completed",
	} {
		if bytes.Contains(data, []byte(needle)) {
			return true
		}
	}
	return false
}

func (t *Tap) observeTyped(data []byte) {
	var ev struct {
		Type     string          `json:"type"`
		Error    json.RawMessage `json:"error"`
		Usage    *wire           `json:"usage"`
		Response *carrier        `json:"response"`
		// Message is an object in message_start and a string in errors.
		Message json.RawMessage `json:"message"`
		Choices []struct {
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
	}
	if json.Unmarshal(data, &ev) != nil {
		return
	}
	switch ev.Type {
	case "error", "response.failed":
		t.failed = true
	case "message_stop", "response.completed", "response.incomplete",
		"image_generation.completed", "image_edit.completed", "transcript.text.done":
		t.ended = true
	case "":
		t.failed = t.failed || (len(ev.Error) > 0 && string(ev.Error) != "null")
	}
	for _, c := range ev.Choices {
		t.stopped = t.stopped || c.FinishReason != ""
	}
	switch {
	case ev.Usage != nil:
		t.record(ev.Usage, true)
	case ev.Response != nil && ev.Response.Usage != nil:
		t.wire.Tools = ev.Response.Tools
		t.record(ev.Response.Usage, true)
	case ev.Type == "message_start":
		var message carrier
		if json.Unmarshal(ev.Message, &message) == nil && message.Usage != nil {
			// the input is known here; the output figure is a placeholder
			t.record(message.Usage, false)
		}
	}
}

func (t *Tap) record(w *wire, final bool) {
	if t.wire.Usage == nil {
		t.wire.Usage = &wire{}
	}
	t.wire.Usage.merge(w)
	t.seen = true
	t.final = t.final || final
}

func (t *Tap) observeGemini(data []byte) {
	var chunk struct {
		Error      json.RawMessage `json:"error"`
		Candidates []struct {
			FinishReason string `json:"finishReason"`
		} `json:"candidates"`
		PromptFeedback struct {
			BlockReason string `json:"blockReason"`
		} `json:"promptFeedback"`
	}
	if json.Unmarshal(data, &chunk) != nil {
		return
	}
	t.failed = t.failed || len(chunk.Error) > 0
	// A refused prompt has no candidates and thus no finish reason.
	t.ended = t.ended || chunk.PromptFeedback.BlockReason != ""
	for _, c := range chunk.Candidates {
		t.ended = t.ended || c.FinishReason != ""
	}
	if t.gemini == nil {
		return
	}
	if u, ok := t.gemini(data); ok {
		// every chunk repeats the running total
		t.native, t.seen, t.final = u, true, t.ended
	}
}
