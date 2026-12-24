package chat

import (
	"encoding/json"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type wireChunk struct {
	ID      string        `json:"id"`
	Object  string        `json:"object"`
	Created int64         `json:"created"`
	Model   string        `json:"model"`
	Choices []chunkChoice `json:"choices"`
	// Usage is absent unless the client asked for it, and then null until the
	// last chunk.
	Usage json.RawMessage `json:"usage,omitempty"`
}

type chunkChoice struct {
	Index        int        `json:"index"`
	Delta        chunkDelta `json:"delta"`
	FinishReason *string    `json:"finish_reason"`
}

type chunkDelta struct {
	Role             string         `json:"role,omitempty"`
	Content          *string        `json:"content,omitempty"`
	Refusal          string         `json:"refusal,omitempty"`
	ReasoningContent string         `json:"reasoning_content,omitempty"`
	ToolCalls        []wireToolCall `json:"tool_calls,omitempty"`
}

type errorChunk struct {
	Error wireError `json:"error"`
}

type streamEncoder struct {
	id, model    string
	created      int64
	includeUsage bool

	block     llm.BlockKind
	calls     int
	hasArgs   bool
	completed bool
}

// NewStreamEncoder returns an encoder of chat.completion.chunk events.
func (Codec) NewStreamEncoder(req *llm.Request) llm.StreamEncoder {
	return &streamEncoder{
		id: newID("chatcmpl-"), model: req.Model,
		created: time.Now().Unix(), includeUsage: req.StreamUsage,
	}
}

// Encode translates one canonical event.
func (e *streamEncoder) Encode(ev llm.Event) ([]sse.Event, error) {
	switch v := ev.(type) {
	case llm.Start:
		e.id = completionID(v.ID)
		if v.Model != "" {
			e.model = v.Model
		}
		empty := ""
		return e.delta(chunkDelta{Role: "assistant", Content: &empty})
	case llm.BlockStart:
		return e.blockStart(v)
	case llm.Delta:
		return e.text(v.Text)
	case llm.BlockEnd:
		// A call without arguments must still hand the client valid JSON.
		if e.block == llm.BlockToolCall && !e.hasArgs {
			return e.text("{}")
		}
	case llm.Finish:
		return e.finish(v)
	case llm.StreamError:
		data, err := json.Marshal(errorChunk{Error: wireError{Message: v.Message, Type: v.Type}})
		return []sse.Event{{Data: data}}, err
	}
	return nil, nil
}

func (e *streamEncoder) blockStart(v llm.BlockStart) ([]sse.Event, error) {
	e.block = v.Kind
	if v.Kind != llm.BlockToolCall {
		return nil, nil
	}
	index := e.calls
	e.calls++
	e.hasArgs = false
	return e.delta(chunkDelta{ToolCalls: []wireToolCall{{
		Index: &index, ID: v.CallID, Type: "function", Function: wireFunction{Name: v.Name},
	}}})
}

func (e *streamEncoder) text(s string) ([]sse.Event, error) {
	if s == "" {
		return nil, nil
	}
	switch e.block {
	case llm.BlockRefusal:
		return e.delta(chunkDelta{Refusal: s})
	case llm.BlockReasoning:
		return e.delta(chunkDelta{ReasoningContent: s})
	case llm.BlockToolCall:
		e.hasArgs = true
		index := max(e.calls-1, 0)
		return e.delta(chunkDelta{ToolCalls: []wireToolCall{{Index: &index, Function: wireFunction{Arguments: arguments(s)}}}})
	default:
		return e.delta(chunkDelta{Content: &s})
	}
}

func (e *streamEncoder) delta(d chunkDelta) ([]sse.Event, error) {
	return e.chunk([]chunkChoice{{Delta: d}}, e.nullUsage())
}

func (e *streamEncoder) nullUsage() json.RawMessage {
	if !e.includeUsage {
		return nil
	}
	return json.RawMessage("null")
}

func (e *streamEncoder) finish(v llm.Finish) ([]sse.Event, error) {
	e.completed = true
	reason := finishReason(v.Stop, e.calls > 0)
	out, err := e.chunk([]chunkChoice{{FinishReason: &reason}}, e.nullUsage())
	if err != nil || !e.includeUsage {
		return out, err
	}
	usage, err := json.Marshal(encodeUsage(v.Usage))
	if err != nil {
		return nil, err
	}
	last, err := e.chunk([]chunkChoice{}, usage)
	return append(out, last...), err
}

func (e *streamEncoder) chunk(choices []chunkChoice, usage json.RawMessage) ([]sse.Event, error) {
	data, err := json.Marshal(wireChunk{
		ID: e.id, Object: "chat.completion.chunk", Created: e.created,
		Model: e.model, Choices: choices, Usage: usage,
	})
	if err != nil {
		return nil, err
	}
	return []sse.Event{{Data: data}}, nil
}

// Close returns the "[DONE]" marker, but not after a failure, so that no client
// takes a broken answer for a finished one.
func (e *streamEncoder) Close() []sse.Event {
	if !e.completed {
		return nil
	}
	return []sse.Event{{Data: []byte("[DONE]")}}
}
