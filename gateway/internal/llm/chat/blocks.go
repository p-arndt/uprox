package chat

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// Bounds on what one stream may make the decoder hold back.
const (
	maxBlocks       = 512
	maxPendingBytes = 32 << 20
)

// blockQueue turns Chat deltas into blocks that never overlap. Text and
// reasoning end when something else starts. A tool call can receive arguments
// until the answer ends, so whatever follows the first one is held back.
type blockQueue struct {
	// open is the block being streamed live; nil when none is.
	open *block
	// held are the blocks waiting for the open tool call to end.
	held  []*block
	calls int
	bytes int
}

type block struct {
	kind  llm.BlockKind
	body  strings.Builder // unsent content of a held or unnamed block
	index *int
	id    string
	name  string
	sent  bool // BlockStart was emitted
}

func (q *blockQueue) text(kind llm.BlockKind, s string) ([]llm.Event, error) {
	if q.calls > 0 {
		last := q.last()
		if last.kind != kind {
			if err := q.hold(&block{kind: kind}); err != nil {
				return nil, err
			}
			last = q.last()
		}
		return nil, q.buffer(last, s)
	}
	var out []llm.Event
	if q.open == nil || q.open.kind != kind {
		if q.open != nil {
			out = append(out, llm.BlockEnd{})
		}
		q.open = &block{kind: kind, sent: true}
		out = append(out, llm.BlockStart{Kind: kind})
	}
	return append(out, llm.Delta{Text: s}), nil
}

func (q *blockQueue) last() *block {
	if n := len(q.held); n > 0 {
		return q.held[n-1]
	}
	return q.open
}

func (q *blockQueue) hold(b *block) error {
	if len(q.held) >= maxBlocks {
		return errTooLarge()
	}
	q.held = append(q.held, b)
	return nil
}

func (q *blockQueue) buffer(b *block, s string) error {
	q.bytes += len(s)
	if q.bytes > maxPendingBytes {
		return errTooLarge()
	}
	b.body.WriteString(s)
	return nil
}

func errTooLarge() error {
	return apierr.New(apierr.UpstreamUnavailable, "The provider stream is too large to reorder")
}

func (q *blockQueue) call(c *wireToolCall) ([]llm.Event, error) {
	var out []llm.Event
	b := q.find(c)
	if b == nil {
		b = &block{kind: llm.BlockToolCall, index: c.Index}
		switch {
		case q.calls > 0:
			if err := q.hold(b); err != nil {
				return nil, err
			}
		default:
			if q.open != nil {
				out = append(out, llm.BlockEnd{})
			}
			q.open = b
		}
		q.calls++
	}
	if b.id == "" {
		b.id = c.ID
	}
	if b.name == "" {
		b.name = c.Function.Name
	}
	args := string(c.Function.Arguments)
	// The open call goes out live once its name is known.
	if b == q.open && b.sent {
		if args != "" {
			out = append(out, llm.Delta{Text: args})
		}
		return out, nil
	}
	if err := q.buffer(b, args); err != nil {
		return nil, err
	}
	if b == q.open && b.name != "" {
		out = append(out, b.start()...)
	}
	return out, nil
}

// find matches a delta to its call. Index is the key, but some servers omit it
// or reuse it, in which case the id or a new name tells the calls apart.
func (q *blockQueue) find(c *wireToolCall) *block {
	var match *block
	for _, b := range append([]*block{q.open}, q.held...) {
		if b == nil || b.kind != llm.BlockToolCall {
			continue
		}
		switch {
		case c.Index != nil:
			if b.index != nil && *b.index == *c.Index && (c.ID == "" || b.id == "" || b.id == c.ID) {
				match = b
			}
		case c.ID != "":
			if b.id == c.ID {
				match = b
			}
		case c.Function.Name == "":
			match = b
		}
	}
	return match
}

func (b *block) start() []llm.Event {
	b.sent = true
	start := llm.BlockStart{Kind: b.kind}
	if b.kind == llm.BlockToolCall {
		if b.id == "" {
			b.id = newID("call_")
		}
		start.CallID, start.Name = b.id, b.name
	}
	out := []llm.Event{start}
	if b.body.Len() > 0 {
		out = append(out, llm.Delta{Text: b.body.String()})
		b.body.Reset()
	}
	return out
}

// flush ends the open block and emits the held ones in order of arrival.
func (q *blockQueue) flush() []llm.Event {
	var out []llm.Event
	if q.open != nil {
		if !q.open.sent {
			out = append(out, q.open.start()...)
		}
		out = append(out, llm.BlockEnd{})
		q.open = nil
	}
	for _, b := range q.held {
		out = append(out, b.start()...)
		out = append(out, llm.BlockEnd{})
	}
	q.held = nil
	return out
}
