package messages_test

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

func decodeStream(t *testing.T, data ...string) ([]llm.Event, error) {
	t.Helper()
	d := messages.Codec{}.NewStreamDecoder()
	var out []llm.Event
	for _, line := range data {
		events, err := d.Decode(sse.Event{Data: []byte(line)})
		if err != nil {
			return out, err
		}
		out = append(out, events...)
	}
	events, err := d.Close()
	return append(out, events...), err
}

func encodeStream(t *testing.T, events ...llm.Event) []sse.Event {
	t.Helper()
	e := messages.Codec{}.NewStreamEncoder(&llm.Request{Model: "m"})
	var out []sse.Event
	for _, ev := range events {
		got, err := e.Encode(ev)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, got...)
	}
	return append(out, e.Close()...)
}

var upstream = []string{
	`{"type":"message_start","message":{"id":"msg_1","model":"claude-opus-5-6","usage":{"input_tokens":5,"cache_read_input_tokens":10,"output_tokens":1}}}`,
	`{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":"","signature":""}}`,
	`{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hm"}}`,
	`{"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig"}}`,
	`{"type":"content_block_stop","index":0}`,
	`{"type":"ping"}`,
	`{"type":"content_block_start","index":1,"content_block":{"type":"redacted_thinking","data":"r"}}`,
	`{"type":"content_block_stop","index":1}`,
	`{"type":"content_block_start","index":2,"content_block":{"type":"text","text":""}}`,
	`{"type":"content_block_delta","index":2,"delta":{"type":"text_delta","text":"hi"}}`,
	`{"type":"content_block_stop","index":2}`,
	`{"type":"content_block_start","index":3,"content_block":{"type":"tool_use","id":"t1","name":"a","input":{}}}`,
	`{"type":"content_block_delta","index":3,"delta":{"type":"input_json_delta","partial_json":""}}`,
	`{"type":"content_block_stop","index":3}`,
	`{"type":"content_block_start","index":4,"content_block":{"type":"tool_use","id":"t2","name":"b","input":{}}}`,
	`{"type":"content_block_delta","index":4,"delta":{"type":"input_json_delta","partial_json":"{\"x\":1}"}}`,
	`{"type":"content_block_stop","index":4}`,
	`{"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}`,
	`{"type":"message_stop"}`,
}

func TestStreamDecode(t *testing.T) {
	t.Parallel()
	got, err := decodeStream(t, upstream...)
	if err != nil {
		t.Fatal(err)
	}
	want := []llm.Event{
		llm.Start{ID: "msg_1", Model: "claude-opus-5-6", Usage: llm.Usage{Input: 15, CacheRead: 10, Output: 1}},
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: "hm"},
		llm.BlockEnd{Blob: &llm.Blob{Origin: llm.FormatMessages, Data: "sig"}},
		llm.BlockStart{Kind: llm.BlockReasoning},
		llm.BlockEnd{Blob: &llm.Blob{Origin: llm.FormatMessages, Kind: "redacted", Data: "r"}},
		llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "hi"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "t1", Name: "a"}, llm.Delta{Text: "{}"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "t2", Name: "b"}, llm.Delta{Text: `{"x":1}`}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool, Usage: llm.Usage{Input: 15, CacheRead: 10, Output: 9}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("events = %#v", got)
	}
}

// Encoding the decoded events and decoding them again must not change them.
func TestStreamRoundTrip(t *testing.T) {
	t.Parallel()
	first, err := decodeStream(t, upstream...)
	if err != nil {
		t.Fatal(err)
	}
	var lines []string
	for _, ev := range encodeStream(t, first...) {
		var body struct{ Type string }
		if err := json.Unmarshal(ev.Data, &body); err != nil || body.Type != ev.Name {
			t.Fatalf("event %q has data %s", ev.Name, ev.Data)
		}
		lines = append(lines, string(ev.Data))
	}
	second, err := decodeStream(t, lines...)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(first, second) {
		t.Errorf("events = %#v", second)
	}
}

func TestStreamEncodeForeignReasoningAndEmptyInput(t *testing.T) {
	t.Parallel()
	blob := &llm.Blob{Origin: llm.FormatGemini, Data: "g"}
	var all strings.Builder
	for _, ev := range encodeStream(t,
		llm.Start{ID: "resp_1"},
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.BlockEnd{Blob: blob},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c", Name: "f"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopEnd},
	) {
		all.Write(ev.Data)
	}
	for _, want := range []string{
		`"signature":"` + blob.Wrap() + `"`, `"partial_json":"{}"`, `"input":{}`, `"stop_reason":"tool_use"`, `"type":"message_stop"`,
	} {
		if !strings.Contains(all.String(), want) {
			t.Errorf("stream = %s, want %s", all.String(), want)
		}
	}
}

func TestStreamErrors(t *testing.T) {
	t.Parallel()
	start := upstream[0]
	got, err := decodeStream(t, start, `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`)
	if err != nil {
		t.Fatal(err)
	}
	failure := llm.StreamError{Type: "overloaded_error", Message: "Overloaded"}
	if len(got) != 2 || got[1] != llm.Event(failure) {
		t.Fatalf("events = %#v", got)
	}
	out := encodeStream(t, failure)
	if len(out) != 1 || out[0].Name != "error" || !strings.Contains(string(out[0].Data), `"type":"overloaded_error"`) {
		t.Errorf("out = %s", out)
	}
	if out := encodeStream(t, llm.StreamError{Type: "server_error"}); !strings.Contains(string(out[0].Data), `"type":"api_error"`) {
		t.Errorf("out = %s", out[0].Data)
	}
	if _, err := decodeStream(t, start); err == nil {
		t.Error("a truncated stream passed")
	}
	if _, err := decodeStream(t, "not json"); err == nil {
		t.Error("garbage passed")
	}
}

// Strict tool calls may stay open when the answer stops early.
func TestStreamUnclosedToolBlock(t *testing.T) {
	t.Parallel()
	got, err := decodeStream(t,
		`{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"t","name":"a","input":{}}}`,
		`{"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":1}}`,
	)
	if err != nil {
		t.Fatal(err)
	}
	want := []llm.Event{
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "t", Name: "a"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopLength, Usage: llm.Usage{Output: 1}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("events = %#v", got)
	}
}
