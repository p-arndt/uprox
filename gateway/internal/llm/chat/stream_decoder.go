package chat

import (
	"bytes"
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type streamChunk struct {
	ID      string `json:"id"`
	Model   string `json:"model"`
	Choices []struct {
		Index        int         `json:"index"`
		Delta        streamDelta `json:"delta"`
		FinishReason string      `json:"finish_reason"`
	} `json:"choices"`
	Usage *wireUsage `json:"usage"`
	// Groq reports usage here unless stream_options asked for it.
	Groq *struct {
		Usage *wireUsage `json:"usage"`
	} `json:"x_groq"`
	Error *wireError `json:"error"`
}

type streamDelta struct {
	Content          string         `json:"content"`
	Reasoning        string         `json:"reasoning"`
	ReasoningContent string         `json:"reasoning_content"`
	Refusal          string         `json:"refusal"`
	ToolCalls        []wireToolCall `json:"tool_calls"`
}

type streamDecoder struct {
	blocks  blockQueue
	usage   *wireUsage
	finish  string
	refused bool
	started bool
	ended   bool // a finish_reason arrived
	done    bool // Finish or StreamError was emitted
}

// NewStreamDecoder returns a decoder of chat.completion.chunk events.
func (Codec) NewStreamDecoder() llm.StreamDecoder { return &streamDecoder{} }

// Decode translates one provider event.
func (d *streamDecoder) Decode(ev sse.Event) ([]llm.Event, error) {
	data := bytes.TrimSpace(ev.Data)
	if d.done || len(data) == 0 {
		return nil, nil
	}
	if string(data) == "[DONE]" {
		if !d.started {
			return nil, errTruncated()
		}
		return d.complete()
	}
	var chunk streamChunk
	if err := json.Unmarshal(data, &chunk); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable stream event")
	}
	if chunk.Error != nil {
		d.done = true
		kind := chunk.Error.Type
		if kind == "" {
			kind = "upstream_error"
		}
		return []llm.Event{llm.StreamError{Type: kind, Message: chunk.Error.Message}}, nil
	}
	return d.chunk(&chunk)
}

func (d *streamDecoder) chunk(c *streamChunk) ([]llm.Event, error) {
	var out []llm.Event
	if !d.started {
		d.started = true
		id := c.ID
		if id == "" {
			id = newID("chatcmpl-")
		}
		out = append(out, llm.Start{ID: id, Model: c.Model})
	}
	if c.Usage != nil {
		d.usage = c.Usage
	} else if c.Groq != nil && c.Groq.Usage != nil {
		d.usage = c.Groq.Usage
	}
	for _, choice := range c.Choices {
		if choice.Index != 0 || d.ended {
			continue
		}
		events, err := d.delta(&choice.Delta)
		if err != nil {
			return nil, err
		}
		out = append(out, events...)
		if choice.FinishReason != "" {
			d.ended, d.finish = true, choice.FinishReason
			out = append(out, d.blocks.flush()...)
		}
	}
	// Usage may trail the finish_reason in a chunk of its own.
	if d.ended && d.usage != nil {
		events, err := d.complete()
		return append(out, events...), err
	}
	return out, nil
}

func (d *streamDecoder) delta(delta *streamDelta) ([]llm.Event, error) {
	reasoning := delta.ReasoningContent
	if reasoning == "" {
		reasoning = delta.Reasoning
	}
	var out []llm.Event
	for _, t := range []struct {
		kind llm.BlockKind
		text string
	}{
		{llm.BlockReasoning, reasoning},
		{llm.BlockText, delta.Content},
		{llm.BlockRefusal, delta.Refusal},
	} {
		if t.text == "" {
			continue
		}
		d.refused = d.refused || t.kind == llm.BlockRefusal
		events, err := d.blocks.text(t.kind, t.text)
		if err != nil {
			return nil, err
		}
		out = append(out, events...)
	}
	for i := range delta.ToolCalls {
		events, err := d.blocks.call(&delta.ToolCalls[i])
		if err != nil {
			return nil, err
		}
		out = append(out, events...)
	}
	return out, nil
}

func (d *streamDecoder) complete() ([]llm.Event, error) {
	d.done = true
	out := d.blocks.flush()
	stop := stopReason(d.finish, d.blocks.calls > 0, d.refused)
	return append(out, llm.Finish{Stop: stop, Usage: decodeUsage(d.usage)}), nil
}

func errTruncated() error {
	return apierr.New(apierr.UpstreamUnavailable, "The provider stream ended early")
}

// Close finishes a stream that had a finish_reason but no "[DONE]".
func (d *streamDecoder) Close() ([]llm.Event, error) {
	switch {
	case d.done:
		return nil, nil
	case d.ended:
		return d.complete()
	}
	return nil, errTruncated()
}
