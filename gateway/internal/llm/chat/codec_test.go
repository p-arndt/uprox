package chat

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const fullRequest = `{
  "model":"m1","stream":true,"stream_options":{"include_usage":true},
  "max_completion_tokens":100,"temperature":0.5,"stop":["x"],"seed":7,"reasoning_effort":"high",
  "parallel_tool_calls":true,"metadata":{"a":"b"},"store":false,"frequency_penalty":0,"n":1,
  "messages":[
    {"role":"system","content":"be brief"},
    {"role":"user","content":[{"type":"text","text":"look"},{"type":"image_url","image_url":{"url":"data:image/png;base64,QUJD"}}]},
    {"role":"assistant","content":null,"reasoning_content":"hm","tool_calls":[
      {"id":"c1","type":"function","function":{"name":"a","arguments":"{}"}},
      {"id":"c2","type":"function","function":{"name":"b","arguments":"{\"x\":1}"}}]},
    {"role":"tool","tool_call_id":"c1","content":"one"},
    {"role":"tool","tool_call_id":"c2","content":"two"},
    {"role":"assistant","content":"done"}
  ],
  "tools":[{"type":"function","function":{"name":"a","description":"d","parameters":{"type":"object"},"strict":true}}],
  "tool_choice":{"type":"function","function":{"name":"a"}},
  "response_format":{"type":"json_schema","json_schema":{"name":"s","schema":{"type":"object"},"strict":true}}
}`

const upstreamRequest = `{
  "model":"m1","stream":true,"stream_options":{"include_usage":true},
  "max_completion_tokens":100,"temperature":0.5,"stop":["x"],"seed":7,"reasoning_effort":"high",
  "parallel_tool_calls":true,
  "messages":[
    {"role":"system","content":"be brief"},
    {"role":"user","content":[{"type":"text","text":"look"},{"type":"image_url","image_url":{"url":"data:image/png;base64,QUJD"}}]},
    {"role":"assistant","content":null,"reasoning_content":"hm","tool_calls":[
      {"id":"c1","type":"function","function":{"name":"a","arguments":"{}"}},
      {"id":"c2","type":"function","function":{"name":"b","arguments":"{\"x\":1}"}}]},
    {"role":"tool","content":"one","tool_call_id":"c1"},
    {"role":"tool","content":"two","tool_call_id":"c2"},
    {"role":"assistant","content":"done"}
  ],
  "tools":[{"type":"function","function":{"name":"a","description":"d","parameters":{"type":"object"},"strict":true}}],
  "tool_choice":{"type":"function","function":{"name":"a"}},
  "response_format":{"type":"json_schema","json_schema":{"name":"s","schema":{"type":"object"},"strict":true}}
}`

var rejected = []struct{ name, body, param string }{
	{"not json", `[`, ""},
	{"no messages", `{"model":"m"}`, "messages"},
	{"unknown field", `{"model":"m","zzz":1}`, "messages"},
	{"unknown field with messages", `{"model":"m","zzz":1,"messages":[{"role":"user","content":"a"}]}`, "zzz"},
	{"hosted tool", `{"model":"m","messages":[{"role":"user","content":"a"}],"tools":[{"type":"web_search"}]}`, "tools"},
	{"two choices", `{"model":"m","n":2}`, "n"},
	{"logprobs", `{"model":"m","logprobs":true}`, "logprobs"},
	{"logit bias", `{"model":"m","logit_bias":{"1":2}}`, "logit_bias"},
	{"penalty", `{"model":"m","presence_penalty":1}`, "presence_penalty"},
	{"store", `{"model":"m","store":true}`, "store"},
	{"audio", `{"model":"m","audio":{},"messages":[{"role":"user","content":"a"}]}`, "audio"},
	{"prediction", `{"model":"m","prediction":{},"messages":[{"role":"user","content":"a"}]}`, "prediction"},
	{"unknown part", `{"model":"m","messages":[{"role":"user","content":[{"type":"input_audio"}]}]}`, "messages[0].content[0].type"},
	{"unknown message field", `{"model":"m","messages":[{"role":"user","content":"a","x":1}]}`, "messages[0].x"},
}

func TestRequestRoundTrip(t *testing.T) {
	t.Parallel()
	req, err := Codec{}.DecodeRequest([]byte(fullRequest))
	if err != nil {
		t.Fatal(err)
	}
	if !req.StreamUsage || !req.Stream {
		t.Error("stream flags lost")
	}
	body, dropped, err := Codec{}.EncodeRequest(req)
	if err != nil {
		t.Fatal(err)
	}
	assertJSON(t, body, upstreamRequest)
	if !slices.Equal(dropped, []string{"metadata"}) {
		t.Errorf("dropped = %v", dropped)
	}
}

func TestEncodeRequestMovesToolMediaBehindToolMessages(t *testing.T) {
	t.Parallel()
	image := llm.Part{Kind: llm.PartImage, URL: "https://x/i.png"}
	body, dropped, err := Codec{}.EncodeRequest(&llm.Request{Model: "m", Items: []llm.Item{
		&llm.Reasoning{Blob: &llm.Blob{Origin: llm.FormatMessages, Data: "sig"}},
		&llm.ToolCall{ID: "1", Name: "a"},
		&llm.ToolCall{ID: "2", Name: "b"},
		&llm.ToolResult{CallID: "1", Parts: []llm.Part{image}},
		&llm.ToolResult{CallID: "2", Parts: []llm.Part{{Kind: llm.PartText, Text: "ok"}}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	assertJSON(t, body, `{"model":"m","messages":[
	  {"role":"assistant","content":null,"tool_calls":[
	    {"id":"1","type":"function","function":{"name":"a","arguments":"{}"}},
	    {"id":"2","type":"function","function":{"name":"b","arguments":"{}"}}]},
	  {"role":"tool","content":"","tool_call_id":"1"},
	  {"role":"tool","content":"ok","tool_call_id":"2"},
	  {"role":"user","content":[{"type":"image_url","image_url":{"url":"https://x/i.png"}}]}]}`)
	if !slices.Equal(dropped, []string{"reasoning"}) {
		t.Errorf("dropped = %v", dropped)
	}
}

func TestEncodeRequestEffortFromBudget(t *testing.T) {
	t.Parallel()
	for budget, want := range map[int]llm.Effort{0: "none", 500: "minimal", 1024: "low", 8000: "medium", 32000: "high"} {
		if got := effortFor(&llm.ReasoningConfig{BudgetTokens: &budget}); got != want {
			t.Errorf("effortFor(%d) = %q, want %q", budget, got, want)
		}
	}
}

const fullResponse = `{"id":"chatcmpl-1","object":"chat.completion","created":1,"model":"m1","choices":[{"index":0,
  "message":{"role":"assistant","content":"hi","reasoning":"hm","tool_calls":[
    {"type":"function","function":{"name":"a","arguments":{"x":1}}},
    {"id":"c2","type":"function","function":{"name":"b","arguments":"{}"}}]},
  "finish_reason":"stop"}],
  "usage":{"prompt_tokens":10,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":4},"completion_tokens_details":{"reasoning_tokens":2}}}`

func TestResponseRoundTrip(t *testing.T) {
	t.Parallel()
	resp, err := Codec{}.DecodeResponse([]byte(fullResponse))
	if err != nil {
		t.Fatal(err)
	}
	if resp.Stop != llm.StopTool {
		t.Errorf("stop = %q", resp.Stop)
	}
	id := resp.Output[2].(*llm.ToolCall).ID
	if id == "" {
		t.Fatal("no call id generated")
	}
	body, err := Codec{}.EncodeResponse(&llm.Request{}, resp)
	if err != nil {
		t.Fatal(err)
	}
	var got wireResponse
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatal(err)
	}
	m := got.Choices[0].Message
	if *m.Content != "hi" || m.ReasoningContent != "hm" || got.Choices[0].FinishReason != "tool_calls" {
		t.Errorf("answer = %s", body)
	}
	if len(m.ToolCalls) != 2 || m.ToolCalls[0].Function.Arguments != `{"x":1}` || m.ToolCalls[0].ID != id {
		t.Errorf("tool calls = %+v", m.ToolCalls)
	}
	want := llm.Usage{Input: 10, Output: 5, CacheRead: 4, Reasoning: 2}
	if decodeUsage(got.Usage) != want {
		t.Errorf("usage = %+v", got.Usage)
	}
}

func TestDecodeResponseErrors(t *testing.T) {
	t.Parallel()
	for _, body := range []string{`x`, `{}`, `{"error":{"message":"no"}}`} {
		if _, err := (Codec{}).DecodeResponse([]byte(body)); err == nil {
			t.Errorf("DecodeResponse(%s) succeeded", body)
		}
	}
}

var fullStream = []string{
	`{"model":"m1","choices":[{"index":0,"delta":{"role":"assistant","content":null}}]}`,
	`{"choices":[{"index":0,"delta":{"reasoning":"think"}}]}`,
	`{"choices":[{"index":0,"delta":{"content":"Hello"}}]}`,
	`{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"name":"a","arguments":"{\"x\":"}}]}}]}`,
	`{"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"id":"c2","function":{"name":"b","arguments":"{"}}]}}]}`,
	`{"choices":[{"index":0,"delta":{"tool_calls":[{"index":0,"function":{"arguments":"1}"}}]}}]}`,
	`{"choices":[{"index":0,"delta":{"tool_calls":[{"index":1,"function":{"arguments":"}"}}]}}]}`,
	`{"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}`,
	`{"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}`,
	`[DONE]`,
}

func TestStreamDecoderSerialisesInterleavedCalls(t *testing.T) {
	t.Parallel()
	got := decodeStream(t, fullStream...)
	id := got[0].(llm.Start).ID
	callID := got[7].(llm.BlockStart).CallID
	if id == "" || callID == "" {
		t.Fatalf("ids not generated: %q %q", id, callID)
	}
	want := []llm.Event{
		llm.Start{ID: id, Model: "m1"},
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: "think"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "Hello"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: callID, Name: "a"}, llm.Delta{Text: `{"x":`}, llm.Delta{Text: "1}"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c2", Name: "b"}, llm.Delta{Text: "{}"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool, Usage: llm.Usage{Input: 10, Output: 5}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("events = %#v", got)
	}
}

func TestStreamDecoderEndings(t *testing.T) {
	t.Parallel()
	got := decodeStream(t, `{"choices":[{"delta":{"content":"a"},"finish_reason":"length"}]}`)
	if f, ok := got[len(got)-1].(llm.Finish); !ok || f.Stop != llm.StopLength {
		t.Errorf("events = %#v", got)
	}
	got = decodeStream(t, `{"error":{"message":"boom","type":"server_error"}}`)
	if !reflect.DeepEqual(got, []llm.Event{llm.StreamError{Type: "server_error", Message: "boom"}}) {
		t.Errorf("events = %#v", got)
	}
	d := Codec{}.NewStreamDecoder()
	if _, err := d.Close(); err == nil {
		t.Error("empty stream closed cleanly")
	}
}

func TestStreamEncoder(t *testing.T) {
	t.Parallel()
	events := encodeStream(t, &llm.Request{Model: "m1", StreamUsage: true}, sampleStream(nil))
	if string(events[len(events)-1].Data) != "[DONE]" {
		t.Fatal("no [DONE]")
	}
	lines := make([]string, len(events))
	for i, e := range events {
		lines[i] = string(e.Data)
	}
	// What the encoder writes, the decoder must read back.
	var text, args, reasoning string
	var names []string
	var kind llm.BlockKind
	var finish llm.Finish
	for _, ev := range decodeStream(t, lines...) {
		switch v := ev.(type) {
		case llm.BlockStart:
			kind = v.Kind
			if v.Name != "" {
				names = append(names, v.Name)
			}
		case llm.Delta:
			switch kind {
			case llm.BlockText:
				text += v.Text
			case llm.BlockReasoning:
				reasoning += v.Text
			case llm.BlockToolCall:
				args += v.Text
			case llm.BlockRefusal:
			}
		case llm.Finish:
			finish = v
		}
	}
	if text != "Hello" || reasoning != "think" || args != `{"x":1}{}` || !slices.Equal(names, []string{"a", "b"}) {
		t.Errorf("text %q reasoning %q args %q names %v", text, reasoning, args, names)
	}
	want := llm.Usage{Input: 10, Output: 5, CacheRead: 4, Reasoning: 2}
	if finish.Stop != llm.StopTool || finish.Usage != want {
		t.Errorf("finish = %+v", finish)
	}
}

func TestStreamEncoderFailureHasNoDoneMarker(t *testing.T) {
	t.Parallel()
	events := encodeStream(t, &llm.Request{}, []llm.Event{llm.StreamError{Type: "server_error", Message: "boom"}})
	if len(events) != 1 {
		t.Fatalf("events = %v", events)
	}
	assertJSON(t, events[0].Data, `{"error":{"message":"boom","type":"server_error","code":null}}`)
}
