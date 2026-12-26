// Package jsonmode cleans up JSON answers of providers that have no JSON mode.
// Such a model is asked for plain JSON, but may still put it in a Markdown code
// block, which would break the client's parser.
package jsonmode

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// Prompted is implemented by upstream codecs that can only ask for JSON in the
// prompt when the client gave no schema.
type Prompted interface{ PromptsForJSON() bool }

// Needed reports whether the answer to req from the given upstream codec has to
// pass through NewDecoder or Apply.
func Needed(codec llm.UpstreamCodec, req *llm.Request) bool {
	p, ok := codec.(Prompted)
	return ok && p.PromptsForJSON() && req.Output != nil && len(req.Output.Schema) == 0
}

const (
	fence = "```"
	// JSON escapes line breaks in strings, so this cannot be part of a value.
	closing = "\n" + fence
)

type state int

const (
	undecided state = iota
	bare            // no fence: everything passes unchanged
	fenced
	ended
)

// stripper removes the fence around one text, which may arrive in pieces.
type stripper struct {
	state state
	held  string
}

func (s *stripper) write(text string) string {
	text = s.held + text
	s.held = ""
	if s.state == undecided {
		start := strings.TrimLeft(text, " \t\r\n")
		opening, body, opened := strings.Cut(start, "\n")
		switch {
		case !strings.HasPrefix(start, fence) && !strings.HasPrefix(fence, start),
			strings.Contains(opening, "{"): // a fence on the same line as the answer
			s.state = bare
		case !opened:
			s.held = text
			return ""
		default:
			s.state, text = fenced, body
		}
	}
	switch s.state {
	case fenced:
		if before, _, found := strings.Cut(text, closing); found {
			s.state = ended
			return before
		}
		for n := len(closing) - 1; n > 0; n-- {
			if strings.HasSuffix(text, closing[:n]) {
				s.held = text[len(text)-n:]
				return text[:len(text)-n]
			}
		}
		return text
	case ended:
		return ""
	case undecided, bare:
	}
	return text
}

// rest returns what was held back, once no more text follows.
func (s *stripper) rest() string {
	held := s.held
	s.held = ""
	return held
}

// Apply cleans a complete response.
func Apply(resp *llm.Response) {
	for _, item := range resp.Output {
		message, ok := item.(*llm.Message)
		if !ok {
			continue
		}
		for i := range message.Parts {
			if p := &message.Parts[i]; p.Kind == llm.PartText {
				var s stripper
				p.Text = s.write(p.Text) + s.rest()
			}
		}
	}
}

type decoder struct {
	inner llm.StreamDecoder
	// text is nil unless a text block is open.
	text *stripper
}

// NewDecoder wraps a provider's decoder.
func NewDecoder(inner llm.StreamDecoder) llm.StreamDecoder { return &decoder{inner: inner} }

// Decode translates one provider event.
func (d *decoder) Decode(ev sse.Event) ([]llm.Event, error) {
	events, err := d.inner.Decode(ev)
	return d.filter(events), err
}

// Close ends the stream.
func (d *decoder) Close() ([]llm.Event, error) {
	events, err := d.inner.Close()
	out := d.filter(events)
	if err != nil {
		out = append(out, d.release()...)
	}
	return out, err
}

func (d *decoder) filter(events []llm.Event) []llm.Event {
	var out []llm.Event
	for _, ev := range events {
		switch v := ev.(type) {
		case llm.BlockStart:
			if v.Kind == llm.BlockText {
				d.text = &stripper{}
			}
		case llm.Delta:
			if d.text != nil {
				out = append(out, deltas(d.text.write(v.Text))...)
				continue
			}
		case llm.BlockEnd, llm.Finish, llm.StreamError:
			out = append(out, d.release()...)
		case llm.Start:
		}
		out = append(out, ev)
	}
	return out
}

func (d *decoder) release() []llm.Event {
	if d.text == nil {
		return nil
	}
	out := deltas(d.text.rest())
	d.text = nil
	return out
}

func deltas(text string) []llm.Event {
	if text == "" {
		return nil
	}
	return []llm.Event{llm.Delta{Text: text}}
}
