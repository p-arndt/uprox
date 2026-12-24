package responses

import (
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

func assertJSON(t *testing.T, got []byte, want string) {
	t.Helper()
	var g, w any
	if err := json.Unmarshal(got, &g); err != nil {
		t.Fatalf("output is not JSON: %v", err)
	}
	if err := json.Unmarshal([]byte(want), &w); err != nil {
		t.Fatalf("expectation is not JSON: %v", err)
	}
	if !reflect.DeepEqual(g, w) {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func decodeStream(t *testing.T, events ...string) []llm.Event {
	t.Helper()
	d := Codec{}.NewStreamDecoder()
	var out []llm.Event
	for _, e := range events {
		got, err := d.Decode(sse.Event{Data: []byte(e)})
		if err != nil {
			t.Fatalf("Decode(%s): %v", e, err)
		}
		out = append(out, got...)
	}
	got, err := d.Close()
	if err != nil {
		t.Fatalf("Close: %v", err)
	}
	return append(out, got...)
}

func encodeStream(t *testing.T, req *llm.Request, events []llm.Event) []sse.Event {
	t.Helper()
	enc := Codec{}.NewStreamEncoder(req)
	var out []sse.Event
	for _, e := range events {
		got, err := enc.Encode(e)
		if err != nil {
			t.Fatalf("Encode(%#v): %v", e, err)
		}
		out = append(out, got...)
	}
	return append(out, enc.Close()...)
}

func TestDecodeRequestRejects(t *testing.T) {
	t.Parallel()
	for _, tc := range rejected {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			_, err := Codec{}.DecodeRequest([]byte(tc.body))
			e, ok := errors.AsType[*apierr.Error](err)
			if !ok || e.Kind != apierr.InvalidRequest {
				t.Fatalf("err = %v, want invalid request", err)
			}
			if e.Param != tc.param {
				t.Errorf("param = %q, want %q (%s)", e.Param, tc.param, e.Message)
			}
		})
	}
}

// sampleStream is an answer with reasoning, text and two parallel tool calls,
// one of them without arguments.
func sampleStream(blob *llm.Blob) []llm.Event {
	return []llm.Event{
		llm.Start{ID: "x", Model: "m1"},
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: "think"}, llm.BlockEnd{Blob: blob},
		llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "Hel"}, llm.Delta{Text: "lo"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "call_1", Name: "a"}, llm.Delta{Text: `{"x":`}, llm.Delta{Text: `1}`}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "call_2", Name: "b"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool, Usage: llm.Usage{Input: 10, Output: 5, CacheRead: 4, Reasoning: 2}},
	}
}

func FuzzDecodeRequest(f *testing.F) {
	f.Add([]byte(fullRequest))
	for _, tc := range rejected {
		f.Add([]byte(tc.body))
	}
	f.Fuzz(func(_ *testing.T, body []byte) {
		req, err := Codec{}.DecodeRequest(body)
		if err != nil {
			return
		}
		_, _, _ = Codec{}.EncodeRequest(req)
	})
}

func FuzzDecodeResponse(f *testing.F) {
	f.Add([]byte(fullResponse))
	f.Add([]byte(`{"error":"x"}`))
	f.Fuzz(func(_ *testing.T, body []byte) {
		resp, err := Codec{}.DecodeResponse(body)
		if err != nil {
			return
		}
		_, _ = Codec{}.EncodeResponse(&llm.Request{}, resp)
	})
}

func FuzzStreamDecoder(f *testing.F) {
	f.Add(strings.Join(fullStream, "\n"))
	f.Fuzz(func(_ *testing.T, lines string) {
		d := Codec{}.NewStreamDecoder()
		enc := Codec{}.NewStreamEncoder(&llm.Request{})
		feed := func(events []llm.Event) {
			for _, e := range events {
				_, _ = enc.Encode(e)
			}
		}
		for line := range strings.SplitSeq(lines, "\n") {
			events, err := d.Decode(sse.Event{Data: []byte(line)})
			if err != nil {
				return
			}
			feed(events)
		}
		events, _ := d.Close()
		feed(events)
		enc.Close()
	})
}
