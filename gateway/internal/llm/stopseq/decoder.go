package stopseq

import (
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type decoder struct {
	inner     llm.StreamDecoder
	sequences []string

	text bool   // the open block is a text block
	held string // text that may be the beginning of a sequence
	hit  string // the sequence that ended the answer
	done bool   // Finish or StreamError was emitted
}

// NewDecoder wraps a provider's decoder. Once a sequence appears, the text
// block is closed and everything that follows is discarded. The Finish event
// with llm.StopSequence is emitted only when the provider's own answer ends,
// because that is when the usage to bill is known; the stream must therefore be
// read to its end as usual.
func NewDecoder(inner llm.StreamDecoder, sequences []string) llm.StreamDecoder {
	sequences = slices.DeleteFunc(slices.Clone(sequences), func(s string) bool { return s == "" })
	return &decoder{inner: inner, sequences: sequences}
}

// Decode translates one provider event.
func (d *decoder) Decode(ev sse.Event) ([]llm.Event, error) {
	events, err := d.inner.Decode(ev)
	out := d.filter(events)
	if err != nil && d.hit != "" {
		// The answer is complete already, so a later fault does not spoil it.
		return append(out, d.finish(llm.Usage{})...), nil
	}
	return out, err
}

// Close ends the stream.
func (d *decoder) Close() ([]llm.Event, error) {
	events, err := d.inner.Close()
	out := d.filter(events)
	if d.hit != "" {
		return append(out, d.finish(llm.Usage{})...), nil
	}
	if err != nil {
		out = append(out, d.release()...)
	}
	return out, err
}

func (d *decoder) finish(usage llm.Usage) []llm.Event {
	if d.done {
		return nil
	}
	d.done = true
	return []llm.Event{llm.Finish{Stop: llm.StopSequence, Sequence: d.hit, Usage: usage}}
}

func (d *decoder) filter(events []llm.Event) []llm.Event {
	var out []llm.Event
	for _, ev := range events {
		if d.hit != "" {
			switch v := ev.(type) {
			case llm.Finish:
				out = append(out, d.finish(v.Usage)...)
			case llm.StreamError:
				out = append(out, d.finish(llm.Usage{})...)
			case llm.Start, llm.BlockStart, llm.Delta, llm.BlockEnd:
			}
			continue
		}
		switch v := ev.(type) {
		case llm.BlockStart:
			d.text = v.Kind == llm.BlockText
		case llm.Delta:
			if d.text {
				out = append(out, d.delta(v.Text)...)
				continue
			}
		case llm.BlockEnd:
			out = append(out, d.release()...)
			d.text = false
		case llm.Finish, llm.StreamError:
			out = append(out, d.release()...)
			d.done = true
		case llm.Start:
		}
		out = append(out, ev)
	}
	return out
}

func (d *decoder) delta(s string) []llm.Event {
	text := d.held + s
	d.held = ""
	start, sequence, found := find(text, d.sequences)
	if !found {
		keep := len(text) - pending(text, d.sequences)
		d.held, text = text[keep:], text[:keep]
		return deltas(text)
	}
	d.hit = sequence
	return append(deltas(text[:start]), llm.BlockEnd{})
}

// release emits the held text once it can no longer become a sequence.
func (d *decoder) release() []llm.Event {
	out := deltas(d.held)
	d.held = ""
	return out
}

func deltas(text string) []llm.Event {
	if text == "" {
		return nil
	}
	return []llm.Event{llm.Delta{Text: text}}
}
