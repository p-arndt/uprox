package responses

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const fullRequest = `{
  "model":"m1","stream":true,"store":false,"include":["reasoning.encrypted_content"],
  "max_output_tokens":100,"temperature":0.5,"reasoning":{"effort":"high","summary":"auto"},
  "parallel_tool_calls":true,"metadata":{"a":"b"},"instructions":"be brief",
  "input":[
    {"role":"user","content":[{"type":"input_text","text":"look"},{"type":"input_image","image_url":"data:image/png;base64,QUJD","detail":"auto"},
      {"type":"input_file","file_data":"data:application/pdf;base64,QUJD","filename":"a.pdf"}]},
    {"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"hm"}],"encrypted_content":"ENC"},
    {"type":"function_call","id":"fc_1","status":"completed","call_id":"c1","name":"a","arguments":"{}"},
    {"type":"function_call","call_id":"c2","name":"b","arguments":"{\"x\":1}"},
    {"type":"function_call_output","call_id":"c1","output":"one"},
    {"type":"function_call_output","call_id":"c2","output":[{"type":"input_text","text":"two"},{"type":"input_image","image_url":"https://x/i.png"}]},
    {"type":"message","id":"msg_1","role":"assistant","status":"completed","content":[{"type":"output_text","text":"done","annotations":[]}]}
  ],
  "tools":[{"type":"function","name":"a","description":"d","parameters":{"type":"object"},"strict":true}],
  "tool_choice":{"type":"function","name":"a"},
  "text":{"format":{"type":"json_schema","name":"s","schema":{"type":"object"},"strict":true}}
}`

const upstreamRequest = `{
  "model":"m1","stream":true,"store":false,"include":["reasoning.encrypted_content"],
  "max_output_tokens":100,"temperature":0.5,"reasoning":{"effort":"high","summary":"auto"},
  "parallel_tool_calls":true,
  "input":[
    {"type":"message","role":"system","content":[{"type":"input_text","text":"be brief"}]},
    {"type":"message","role":"user","content":[{"type":"input_text","text":"look"},{"type":"input_image","image_url":"data:image/png;base64,QUJD","detail":"auto"},
      {"type":"input_file","file_data":"data:application/pdf;base64,QUJD","filename":"a.pdf"}]},
    {"type":"reasoning","summary":[{"type":"summary_text","text":"hm"}],"encrypted_content":"ENC"},
    {"type":"function_call","call_id":"c1","name":"a","arguments":"{}"},
    {"type":"function_call","call_id":"c2","name":"b","arguments":"{\"x\":1}"},
    {"type":"function_call_output","call_id":"c1","output":"one"},
    {"type":"function_call_output","call_id":"c2","output":[{"type":"input_text","text":"two"},{"type":"input_image","image_url":"https://x/i.png","detail":"auto"}]},
    {"type":"message","role":"assistant","content":[{"type":"output_text","text":"done"}]}
  ],
  "tools":[{"type":"function","name":"a","description":"d","parameters":{"type":"object"},"strict":true}],
  "tool_choice":{"type":"function","name":"a"},
  "text":{"format":{"type":"json_schema","name":"s","schema":{"type":"object"},"strict":true}}
}`

var rejected = []struct{ name, body, param string }{
	{"not json", `[`, ""},
	{"no input", `{"model":"m"}`, "input"},
	{"previous response", `{"model":"m","previous_response_id":"resp_1"}`, "previous_response_id"},
	{"conversation", `{"model":"m","conversation":"c"}`, "conversation"},
	{"background", `{"model":"m","background":true}`, "background"},
	{"store", `{"model":"m","store":true}`, "store"},
	{"template", `{"model":"m","prompt":{"id":"p"}}`, "prompt"},
	{"unknown field", `{"model":"m","input":"a","zzz":1}`, "zzz"},
	{"hosted tool", `{"model":"m","input":"a","tools":[{"type":"web_search"}]}`, "tools"},
	{"unknown tool input", `{"model":"m","input":"a","tools":[{"type":"custom","name":"a","format":{"type":"x"}}]}`, "tools[0].format.type"},
	{"hosted tool in a namespace", `{"model":"m","input":"a","tools":[{"type":"namespace","name":"n","tools":[{"type":"web_search"}]}]}`, "tools"},
	{"ambiguous names", `{"model":"m","input":"a","tools":[{"type":"function","name":"n__a"},{"type":"namespace","name":"n","tools":[{"type":"function","name":"a"}]}]}`, "tools"},
	{"truncation", `{"model":"m","truncation":"auto"}`, "truncation"},
	{"item reference", `{"model":"m","input":[{"type":"item_reference","id":"x"}]}`, "input[0].type"},
	{"uploaded file", `{"model":"m","input":[{"role":"user","content":[{"type":"input_image","file_id":"f"}]}]}`, "input[0].content[0].file_id"},
	{"unknown item field", `{"model":"m","input":[{"role":"user","content":"a","x":1}]}`, "input[0].x"},
}

func TestRequestRoundTrip(t *testing.T) {
	t.Parallel()
	req, err := Codec{}.DecodeRequest([]byte(fullRequest))
	if err != nil {
		t.Fatal(err)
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

func TestEncodeRequestForeignState(t *testing.T) {
	t.Parallel()
	body, dropped, err := Codec{}.EncodeRequest(&llm.Request{
		Model: "m",
		Items: []llm.Item{&llm.Reasoning{Text: "x", Blob: &llm.Blob{Origin: llm.FormatMessages, Data: "sig"}}},
		Tools: []llm.Tool{{Name: "a"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	assertJSON(t, body, `{"model":"m","input":[],"store":false,"include":["reasoning.encrypted_content"],
	  "tools":[{"type":"function","name":"a","parameters":{"type":"object","properties":{}},"strict":false}]}`)
	if !slices.Equal(dropped, []string{"reasoning"}) {
		t.Errorf("dropped = %v", dropped)
	}
	seed := int64(1)
	if _, _, err := (Codec{}).EncodeRequest(&llm.Request{Seed: &seed}); err == nil {
		t.Error("seed was accepted")
	}
}

func TestDecodeRequestTagsForeignBlob(t *testing.T) {
	t.Parallel()
	blob := &llm.Blob{Origin: llm.FormatMessages, Data: "sig"}
	req, err := Codec{}.DecodeRequest([]byte(`{"model":"m","input":[{"type":"reasoning","summary":[],"encrypted_content":"` + clientBlob(blob) + `"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := req.Items[0].(*llm.Reasoning).Blob; !reflect.DeepEqual(got, blob) {
		t.Errorf("blob = %+v", got)
	}
}

const fullResponse = `{"id":"resp_1","model":"m1","status":"completed","output":[
  {"type":"reasoning","id":"rs_1","summary":[{"type":"summary_text","text":"hm"}],"encrypted_content":"ENC"},
  {"type":"message","id":"msg_1","role":"assistant","content":[{"type":"output_text","text":"hi","annotations":[]}]},
  {"type":"function_call","call_id":"c1","name":"a","arguments":"{}"},
  {"type":"function_call","call_id":"c2","name":"b","arguments":"{}"}],
  "usage":{"input_tokens":10,"output_tokens":5,"input_tokens_details":{"cached_tokens":4},"output_tokens_details":{"reasoning_tokens":2}}}`

func TestResponseRoundTrip(t *testing.T) {
	t.Parallel()
	resp, err := Codec{}.DecodeResponse([]byte(fullResponse))
	if err != nil {
		t.Fatal(err)
	}
	if resp.Stop != llm.StopTool || len(resp.Output) != 4 {
		t.Fatalf("resp = %+v", resp)
	}
	body, err := Codec{}.EncodeResponse(&llm.Request{Model: "m1"}, resp)
	if err != nil {
		t.Fatal(err)
	}
	again, err := Codec{}.DecodeResponse(body)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(again, resp) {
		t.Errorf("round trip changed the response: %s", body)
	}
}

func TestDecodeResponseStops(t *testing.T) {
	t.Parallel()
	for body, want := range map[string]llm.StopReason{
		`{"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"}}`: llm.StopLength,
		`{"status":"incomplete","incomplete_details":{"reason":"content_filter"}}`:    llm.StopFilter,
		`{"status":"completed"}`: llm.StopEnd,
	} {
		resp, err := Codec{}.DecodeResponse([]byte(body))
		if err != nil || resp.Stop != want {
			t.Errorf("DecodeResponse(%s) = %+v, %v", body, resp, err)
		}
	}
	for _, body := range []string{`x`, `{"status":"failed","error":{"message":"no"}}`, `{}`} {
		if _, err := (Codec{}).DecodeResponse([]byte(body)); err == nil {
			t.Errorf("DecodeResponse(%s) succeeded", body)
		}
	}
}

var fullStream = []string{
	`{"type":"response.created","response":{"id":"resp_1","model":"m1"}}`,
	`{"type":"response.output_item.added","output_index":0,"item":{"type":"reasoning","id":"rs_1"}}`,
	`{"type":"response.reasoning_summary_text.delta","output_index":0,"delta":"think"}`,
	`{"type":"response.output_item.done","output_index":0,"item":{"type":"reasoning","encrypted_content":"ENC","summary":[{"text":"think"}]}}`,
	`{"type":"response.output_item.added","output_index":1,"item":{"type":"message"}}`,
	`{"type":"response.content_part.added","output_index":1,"part":{"type":"output_text","text":""}}`,
	`{"type":"response.output_text.delta","output_index":1,"delta":"Hello"}`,
	`{"type":"response.content_part.done","output_index":1}`,
	`{"type":"response.output_item.done","output_index":1,"item":{"type":"message"}}`,
	`{"type":"response.output_item.added","output_index":2,"item":{"type":"function_call","call_id":"c1","name":"a","arguments":""}}`,
	`{"type":"response.function_call_arguments.delta","output_index":2,"delta":"{}"}`,
	`{"type":"response.output_item.done","output_index":2,"item":{"type":"function_call","call_id":"c1","name":"a","arguments":"{}"}}`,
	`{"type":"response.output_item.done","output_index":3,"item":{"type":"function_call","call_id":"c2","name":"b","arguments":"{}"}}`,
	`{"type":"response.completed","response":{"status":"completed","usage":{"input_tokens":10,"output_tokens":5}}}`,
}

func TestStreamDecoder(t *testing.T) {
	t.Parallel()
	want := []llm.Event{
		llm.Start{ID: "resp_1", Model: "m1"},
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: "think"},
		llm.BlockEnd{Blob: &llm.Blob{Origin: llm.FormatResponses, Data: "ENC"}},
		llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "Hello"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c1", Name: "a"}, llm.Delta{Text: "{}"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c2", Name: "b"}, llm.Delta{Text: "{}"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool, Usage: llm.Usage{Input: 10, Output: 5}},
	}
	if got := decodeStream(t, fullStream...); !reflect.DeepEqual(got, want) {
		t.Errorf("events = %#v", got)
	}
}

func TestStreamDecoderFailures(t *testing.T) {
	t.Parallel()
	for _, ev := range []string{
		`{"type":"error","code":"rate_limit_exceeded","message":"slow"}`,
		`{"type":"error","error":{"code":"rate_limit_exceeded","message":"slow"}}`,
		`{"type":"response.failed","response":{"error":{"code":"rate_limit_exceeded","message":"slow"}}}`,
	} {
		got := decodeStream(t, ev)
		if want := (llm.StreamError{Type: "rate_limit_exceeded", Message: "slow"}); got[len(got)-1] != want {
			t.Errorf("events for %s = %#v", ev, got)
		}
	}
	d := Codec{}.NewStreamDecoder()
	if _, err := d.Close(); err == nil {
		t.Error("truncated stream closed cleanly")
	}
}

type streamed struct {
	Type     string       `json:"type"`
	Sequence int          `json:"sequence_number"`
	Response wireResponse `json:"response"`
}

func parse(t *testing.T, raw []byte) streamed {
	t.Helper()
	var s streamed
	if err := json.Unmarshal(raw, &s); err != nil {
		t.Fatal(err)
	}
	return s
}

func TestStreamEncoderSequence(t *testing.T) {
	t.Parallel()
	blob := &llm.Blob{Origin: llm.FormatMessages, Data: "sig"}
	events := encodeStream(t, &llm.Request{Model: "m1"}, sampleStream(blob))
	types := make([]string, len(events))
	for i, ev := range events {
		s := parse(t, ev.Data)
		if s.Type != ev.Name || s.Sequence != i {
			t.Errorf("event %d: name %q type %q sequence %d", i, ev.Name, s.Type, s.Sequence)
		}
		types[i] = strings.TrimPrefix(ev.Name, "response.")
	}
	want := []string{
		"created", "in_progress",
		"output_item.added", "reasoning_summary_part.added", "reasoning_summary_text.delta",
		"reasoning_summary_text.done", "reasoning_summary_part.done", "output_item.done",
		"output_item.added", "content_part.added", "output_text.delta", "output_text.delta",
		"output_text.done", "content_part.done", "output_item.done",
		"output_item.added", "function_call_arguments.delta", "function_call_arguments.delta",
		"function_call_arguments.done", "output_item.done",
		"output_item.added", "function_call_arguments.delta", "function_call_arguments.done", "output_item.done",
		"completed",
	}
	if !slices.Equal(types, want) {
		t.Errorf("types = %v", types)
	}
	final := parse(t, events[len(events)-1].Data).Response
	out := final.Output
	if len(out) != 4 || out[0].EncryptedContent != blob.Wrap() || *(*out[1].Content)[0].Text != "Hello" ||
		*out[2].Arguments != `{"x":1}` || *out[3].Arguments != "{}" {
		t.Errorf("final output = %s", events[len(events)-1].Data)
	}
	if final.Usage.InputDetails.CachedTokens != 4 || final.Usage.OutputDetails.ReasoningTokens != 2 {
		t.Errorf("usage = %+v", final.Usage)
	}
}

func TestStreamEncoderEndings(t *testing.T) {
	t.Parallel()
	open := []llm.Event{llm.Start{}, llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "par"}}
	for name, tc := range map[string]struct {
		last         llm.Event
		kind, status string
	}{
		"length": {llm.Finish{Stop: llm.StopLength}, "response.incomplete", "incomplete"},
		"error":  {llm.StreamError{Message: "boom"}, "response.failed", "failed"},
	} {
		events := encodeStream(t, &llm.Request{}, append(slices.Clone(open), tc.last))
		last := events[len(events)-1]
		r := parse(t, last.Data).Response
		if last.Name != tc.kind || r.Status != tc.status || len(r.Output) != 1 ||
			r.Output[0].Status != "incomplete" || *(*r.Output[0].Content)[0].Text != "par" {
			t.Errorf("%s: %s %s", name, last.Name, last.Data)
		}
	}
}
