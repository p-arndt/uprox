package usage

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
)

func figures(u domain.Usage) [4]int64 {
	out := [4]int64{-1, -1, -1, -1}
	for i, v := range []*int64{u.Input, u.Output, u.CacheRead, u.CacheWrite} {
		if v != nil {
			out[i] = *v
		}
	}
	return out
}

func TestFromBody(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		in   string
		want [4]int64
		ok   bool
	}{
		"chat":              {`{"usage":{"prompt_tokens":10,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":4}}}`, [4]int64{10, 5, 4, -1}, true},
		"responses":         {`{"usage":{"input_tokens":10,"output_tokens":5,"input_tokens_details":{"cached_tokens":0}}}`, [4]int64{10, 5, 0, -1}, true},
		"messages":          {`{"usage":{"input_tokens":10,"output_tokens":5,"cache_read_input_tokens":100,"cache_creation_input_tokens":20}}`, [4]int64{130, 5, 100, 20}, true},
		"embeddings":        {`{"usage":{"prompt_tokens":7,"total_tokens":7}}`, [4]int64{7, -1, -1, -1}, true},
		"negative is unset": {`{"usage":{"prompt_tokens":-7,"completion_tokens":2}}`, [4]int64{-1, 2, -1, -1}, true},
		"text is unset":     {`{"usage":{"prompt_tokens":"x","completion_tokens":2.0}}`, [4]int64{-1, 2, -1, -1}, true},
		"null usage":        {`{"usage":null}`, [4]int64{-1, -1, -1, -1}, false},
		"not json":          {"1\n00:00 --> hello", [4]int64{-1, -1, -1, -1}, false},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			u, ok := FromBody([]byte(tt.in))
			if ok != tt.ok || figures(u.Total) != tt.want {
				t.Errorf("got %v %v, want %v %v", figures(u.Total), ok, tt.want, tt.ok)
			}
		})
	}
}

func TestOneHourCacheWrites(t *testing.T) {
	t.Parallel()
	const usage = `"usage":{"input_tokens":1,"cache_creation_input_tokens":9,"cache_creation":{"ephemeral_1h_input_tokens":7},"output_tokens":0}`
	r, _ := FromBody([]byte("{" + usage + "}"))
	tap := NewTap(llm.FormatMessages, nil)
	tap.Observe([]byte(`{"type":"message_start","message":{` + usage + "}}"))
	tap.Observe([]byte(`{"type":"message_delta","usage":{"output_tokens":2}}`))
	streamed, _ := tap.Usage()
	for _, u := range []domain.Usage{r.Total, streamed.Total} {
		if u.CacheWriteLong == nil || *u.CacheWriteLong != 7 || *u.CacheWrite != 9 {
			t.Errorf("usage %+v", u)
		}
	}
}

func TestTap(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		format               llm.Format
		events               []string
		want                 [4]int64
		final, ended, failed bool
	}{
		"chat": {llm.FormatChat, []string{
			`{"choices":[{"delta":{"content":"usage"}}],"usage":null}`,
			`{"choices":[],"usage":{"prompt_tokens":3,"completion_tokens":2}}`, `[DONE]`,
		}, [4]int64{3, 2, -1, -1}, true, true, false},
		"responses": {llm.FormatResponses, []string{
			`{"type":"response.created","response":{"usage":null}}`,
			`{"type":"response.completed","response":{"usage":{"input_tokens":3,"output_tokens":2}}}`,
		}, [4]int64{3, 2, -1, -1}, true, true, false},
		"messages": {llm.FormatMessages, []string{
			`{"type":"message_start","message":{"usage":{"input_tokens":3,"output_tokens":1,"cache_read_input_tokens":7}}}`,
			`{"type":"message_delta","usage":{"output_tokens":9}}`, `{"type":"message_stop"}`,
		}, [4]int64{10, 9, 7, -1}, true, true, false},
		"messages cut": {llm.FormatMessages, []string{
			`{"type":"message_start","message":{"usage":{"input_tokens":3,"output_tokens":1}}}`,
		}, [4]int64{3, 1, -1, -1}, false, false, false},
		"messages error": {llm.FormatMessages, []string{
			`{"type":"error","error":{"type":"overloaded_error","message":"x"}}`,
		}, [4]int64{-1, -1, -1, -1}, false, false, true},
		"responses error": {llm.FormatResponses, []string{
			`{"type":"error","code":"x","message":"y","error":null}`,
		}, [4]int64{-1, -1, -1, -1}, false, false, true},
		"gemini": {llm.FormatGemini, []string{
			`{"candidates":[{}],"usageMetadata":{"promptTokenCount":3}}`,
			`{"candidates":[{"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":4,"thoughtsTokenCount":2}}`,
		}, [4]int64{3, 6, -1, -1}, true, true, false},
		"model text cannot forge usage": {llm.FormatChat, []string{
			`{"choices":[{"delta":{"content":"\"usage\":{\"prompt_tokens\":0}"}}]}`,
		}, [4]int64{-1, -1, -1, -1}, false, false, false},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			tap := NewTap(tt.format, gemini.NativeUsage)
			for _, ev := range tt.events {
				tap.Observe([]byte(ev))
			}
			u, _ := tap.Usage()
			if figures(u.Total) != tt.want || tap.Final() != tt.final || tap.Ended() != tt.ended || tap.Failed() != tt.failed {
				t.Errorf("got %v final=%v ended=%v failed=%v", figures(u.Total), tap.Final(), tap.Ended(), tap.Failed())
			}
		})
	}
}

func FuzzTap(f *testing.F) {
	f.Add("chat", []byte(`{"usage":{"prompt_tokens":1e400}}`))
	f.Add("messages", []byte(`{"type":"message_start","message":"x"}`))
	f.Add("gemini", []byte(`{"usageMetadata":{}}`))
	f.Fuzz(func(t *testing.T, format string, data []byte) {
		tap := NewTap(llm.Format(format), gemini.NativeUsage)
		tap.Observe(data)
		u, _ := tap.Usage()
		for _, v := range figures(u.Total) {
			if v < -1 {
				t.Fatalf("negative figure %d from %q", v, data)
			}
		}
	})
}
