package gemini_test

import (
	"fmt"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// describe renders items or events compactly so that order is easy to assert.
func describe[T any](values []T) string {
	var out []string
	for _, v := range values {
		switch x := any(v).(type) {
		case *llm.Reasoning:
			out = append(out, fmt.Sprintf("reasoning(%s,%s)", x.Text, blob(x.Blob)))
		case *llm.Message:
			out = append(out, "message("+x.Parts[0].Text+")")
		case *llm.ToolCall:
			out = append(out, "call("+x.Name+","+x.Arguments+")")
		case llm.Start:
			out = append(out, "start")
		case llm.BlockStart:
			out = append(out, fmt.Sprintf("open%d", x.Kind))
		case llm.Delta:
			out = append(out, "delta("+x.Text+")")
		case llm.BlockEnd:
			out = append(out, "end("+blob(x.Blob)+")")
		case llm.Finish:
			out = append(out, fmt.Sprintf("finish(%s,%d/%d)", x.Stop, x.Usage.Input, x.Usage.Output))
		case llm.StreamError:
			out = append(out, "error("+x.Type+")")
		}
	}
	return strings.Join(out, " ")
}

func blob(b *llm.Blob) string {
	data, _ := b.For(llm.FormatGemini)
	return data
}

func TestDecodeResponse(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, body, output string
		stop               llm.StopReason
		fails              bool
	}{
		{name: "signatures precede their items",
			body:   `{"candidates":[{"content":{"parts":[{"thought":true,"text":"hm"},{"functionCall":{"name":"f","args":{"a":1}},"thoughtSignature":"S1"},{"text":"a","thoughtSignature":"S2"},{"text":"b"},{"text":"","thoughtSignature":"S3"}]},"finishReason":"STOP"}]}`,
			output: `reasoning(hm,S1) call(f,{"a":1}) reasoning(,S2) message(ab) reasoning(,S3)`, stop: llm.StopTool},
		{name: "length", body: `{"candidates":[{"content":{"parts":[{"text":"x"}]},"finishReason":"MAX_TOKENS"}]}`,
			output: "message(x)", stop: llm.StopLength},
		{name: "safety", body: `{"candidates":[{"finishReason":"SAFETY"}]}`, stop: llm.StopFilter},
		{name: "blocked prompt", body: `{"promptFeedback":{"blockReason":"OTHER"}}`, stop: llm.StopFilter},
		{name: "malformed call", body: `{"candidates":[{"finishReason":"MALFORMED_FUNCTION_CALL"}]}`, fails: true},
		{name: "empty", body: `{}`, fails: true},
		{name: "media", body: `{"candidates":[{"content":{"parts":[{"inlineData":{"data":"A"}}]}}]}`, fails: true},
		{name: "nameless call", body: `{"candidates":[{"content":{"parts":[{"functionCall":{}}]}}]}`, fails: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := gemini.Codec{}.DecodeResponse([]byte(tt.body))
			if (err != nil) != tt.fails {
				t.Fatalf("err = %v", err)
			}
			if tt.fails {
				return
			}
			if d := describe(got.Output); d != tt.output || got.Stop != tt.stop {
				t.Errorf("got %q stop %q", d, got.Stop)
			}
		})
	}
}

func TestDecodeResponseUsageAndCallIDs(t *testing.T) {
	t.Parallel()
	got, err := gemini.Codec{}.DecodeResponse([]byte(`{"candidates":[{"content":{"parts":[{"functionCall":{"name":"f"}},{"functionCall":{"name":"f"}},{"functionCall":{"id":"own","name":"f"}}]}}],
		"usageMetadata":{"promptTokenCount":10,"cachedContentTokenCount":4,"candidatesTokenCount":3,"thoughtsTokenCount":2}}`))
	if err != nil {
		t.Fatal(err)
	}
	if want := (llm.Usage{Input: 10, Output: 5, CacheRead: 4, Reasoning: 2}); got.Usage != want {
		t.Errorf("usage = %+v", got.Usage)
	}
	var ids []string
	for _, item := range got.Output {
		ids = append(ids, item.(*llm.ToolCall).ID)
	}
	if len(ids) != 3 || ids[0] == "" || ids[0] == ids[1] || ids[2] != "own" {
		t.Errorf("ids = %v", ids)
	}
}

func TestStreamDecoder(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name   string
		chunks []string
		want   string
		cut    bool
	}{
		{name: "block changes",
			chunks: []string{
				`{"candidates":[{"content":{"parts":[{"thought":true,"text":"hm"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":"a"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":"b"},{"functionCall":{"id":"1","name":"f"},"thoughtSignature":"S"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":""}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":2,"candidatesTokenCount":3}}`,
			},
			want: "start open2 delta(hm) end() open0 delta(a) delta(b) end() open2 end(S) open3 delta({}) end() finish(tool,2/3)"},
		{name: "signed thought and trailing signature",
			chunks: []string{
				`{"candidates":[{"content":{"parts":[{"thought":true,"text":"hm","thoughtSignature":"T"},{"text":"a"}]}}]}`,
				`{"candidates":[{"content":{"parts":[{"text":"","thoughtSignature":"S"}]},"finishReason":"STOP"}]}`,
			},
			want: "start open2 delta(hm) end(T) open0 delta(a) end() open2 end(S) finish(end,0/0)"},
		{name: "blocked", chunks: []string{`{"promptFeedback":{"blockReason":"SAFETY"}}`}, want: "start finish(filter,0/0)"},
		{name: "provider error", chunks: []string{`{"error":{"status":"UNAVAILABLE"}}`}, want: "error(UNAVAILABLE)"},
		{name: "broken finish",
			chunks: []string{`{"candidates":[{"content":{"parts":[{"text":"a"}]},"finishReason":"MALFORMED_FUNCTION_CALL"}]}`},
			want:   "start open0 delta(a) end() error(MALFORMED_FUNCTION_CALL)"},
		{name: "cut off", chunks: []string{`{"candidates":[{"content":{"parts":[{"text":"a"}]}}]}`},
			want: "start open0 delta(a)", cut: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			decoder := gemini.Codec{}.NewStreamDecoder()
			var events []llm.Event
			for _, chunk := range tt.chunks {
				got, err := decoder.Decode(sse.Event{Data: []byte(chunk)})
				if err != nil {
					t.Fatal(err)
				}
				events = append(events, got...)
			}
			_, err := decoder.Close()
			if (err != nil) != tt.cut {
				t.Errorf("close err = %v", err)
			}
			if got := describe(events); got != tt.want {
				t.Errorf("got  %s\nwant %s", got, tt.want)
			}
		})
	}
}

func FuzzDecodeResponse(f *testing.F) {
	f.Add([]byte(`{"candidates":[{"content":{"parts":[{"text":"a","thoughtSignature":"s"},{"functionCall":{"name":"f"}}]},"finishReason":"STOP"}]}`))
	f.Add([]byte(`{"promptFeedback":{"blockReason":"SAFETY"}}`))
	f.Fuzz(func(_ *testing.T, body []byte) {
		_, _ = gemini.Codec{}.DecodeResponse(body)
	})
}

func FuzzStreamDecoder(f *testing.F) {
	f.Add([]byte(`{"candidates":[{"content":{"parts":[{"thought":true,"text":"a"}]}}]}`), []byte("[DONE]"))
	f.Fuzz(func(t *testing.T, first, second []byte) {
		decoder := gemini.Codec{}.NewStreamDecoder()
		open := 0
		for _, data := range [][]byte{first, second} {
			events, err := decoder.Decode(sse.Event{Data: data})
			if err != nil {
				return
			}
			for _, ev := range events {
				switch ev.(type) {
				case llm.BlockStart:
					open++
				case llm.BlockEnd:
					open--
				}
				if open < 0 || open > 1 {
					t.Fatalf("unbalanced blocks after %q %q", first, second)
				}
			}
		}
		_, _ = decoder.Close()
	})
}
