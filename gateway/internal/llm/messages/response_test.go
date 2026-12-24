package messages_test

import (
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
)

func TestUsageConversion(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	resp, err := codec.DecodeResponse([]byte(`{"type":"message","content":[],"stop_reason":"end_turn","usage":{
	 "input_tokens":10,"cache_creation_input_tokens":20,"cache_read_input_tokens":30,"output_tokens":7,
	 "output_tokens_details":{"thinking_tokens":3}}}`))
	if err != nil {
		t.Fatal(err)
	}
	want := llm.Usage{Input: 60, Output: 7, CacheRead: 30, CacheWrite: 20, Reasoning: 3}
	if resp.Usage != want {
		t.Fatalf("usage = %+v", resp.Usage)
	}
	out, err := codec.EncodeResponse(&llm.Request{Model: "m"}, resp)
	if err != nil {
		t.Fatal(err)
	}
	const usage = `"usage":{"input_tokens":10,"cache_creation_input_tokens":20,"cache_read_input_tokens":30,"output_tokens":7,"output_tokens_details":{"thinking_tokens":3},"cache_creation":{"ephemeral_5m_input_tokens":20,"ephemeral_1h_input_tokens":0}}`
	if !strings.Contains(string(out), usage) {
		t.Errorf("body = %s", out)
	}
}

func TestStopReasons(t *testing.T) {
	t.Parallel()
	tests := []struct {
		wire string
		stop llm.StopReason
		back string
	}{
		{"end_turn", llm.StopEnd, "end_turn"},
		{"stop_sequence", llm.StopSequence, "stop_sequence"},
		{"pause_turn", llm.StopEnd, "end_turn"},
		{"max_tokens", llm.StopLength, "max_tokens"},
		{"model_context_window_exceeded", llm.StopLength, "max_tokens"},
		{"tool_use", llm.StopTool, "tool_use"},
		{"refusal", llm.StopRefusal, "refusal"},
	}
	for _, tt := range tests {
		t.Run(tt.wire, func(t *testing.T) {
			t.Parallel()
			codec := messages.Codec{}
			resp, err := codec.DecodeResponse([]byte(`{"type":"message","content":[],"stop_reason":"` + tt.wire + `"}`))
			if err != nil {
				t.Fatal(err)
			}
			if resp.Stop != tt.stop {
				t.Errorf("stop = %q, want %q", resp.Stop, tt.stop)
			}
			out, err := codec.EncodeResponse(&llm.Request{}, resp)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(out), `"stop_reason":"`+tt.back+`"`) {
				t.Errorf("body = %s", out)
			}
		})
	}
}

func TestEncodeResponseToolArguments(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	call := func(args string, stop llm.StopReason) (string, error) {
		out, err := codec.EncodeResponse(&llm.Request{}, &llm.Response{Stop: stop, Output: []llm.Item{&llm.ToolCall{ID: "c", Name: "f", Arguments: args}}})
		return string(out), err
	}
	if out, err := call("", llm.StopEnd); err != nil || !strings.Contains(out, `"input":{}`) || !strings.Contains(out, `"stop_reason":"tool_use"`) {
		t.Errorf("empty arguments: %s %v", out, err)
	}
	if _, err := call(`{"a":`, llm.StopTool); err == nil {
		t.Error("broken arguments passed")
	}
	if out, err := call(`{"a":`, llm.StopLength); err != nil || !strings.Contains(out, `"input":{}`) {
		t.Errorf("cut off arguments: %s %v", out, err)
	}
}

func TestDecodeResponseRejectsErrors(t *testing.T) {
	t.Parallel()
	for _, body := range []string{"", "[]", `{"type":"error","error":{"type":"overloaded_error"}}`} {
		if _, err := (messages.Codec{}).DecodeResponse([]byte(body)); err == nil {
			t.Errorf("body %q accepted", body)
		}
	}
}
