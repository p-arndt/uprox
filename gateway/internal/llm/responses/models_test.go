package responses

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func TestClampEffort(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		model      string
		want, sent llm.Effort
	}{
		{"gpt-6.2-sol", "none", "low"},
		{"gpt-6.2-sol", "minimal", "low"},
		{"gpt-6.2-sol", "max", "max"},
		{"gpt-6-sol", "none", "none"},
		{"gpt-6-sol", "minimal", "low"},
		{"gpt-5.4-2026-03-05", "max", "xhigh"},
		{"gpt-5.5-pro", "low", "medium"},
		{"gpt-5", "none", "minimal"},
		{"o3", "xhigh", "high"},
		{"gpt-4.1", "high", ""},
		{"my-deployment", "none", ""},
		{"my-deployment", "minimal", "low"},
		{"my-deployment", "xhigh", "xhigh"},
	} {
		if got := clampEffort(tc.model, tc.want); got != tc.sent {
			t.Errorf("clampEffort(%s, %s) = %q, want %q", tc.model, tc.want, got, tc.sent)
		}
	}
}

func TestChatRefusesTools(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		model  string
		effort llm.Effort
		want   bool
	}{
		{"gpt-6.2-sol", "", true},
		{"gpt-6.2-sol", "low", true},
		{"gpt-6.2-sol", "none", true}, // cannot turn reasoning off
		{"gpt-6-luna", "", true},
		{"gpt-6-luna", "none", false},
		{"gpt-7", "", true},
		{"gpt-5.10", "", true},
		{"gpt-5.5", "", false},
		{"gpt-5.4-2026-03-05", "low", true},
		{"gpt-5.4", "none", false},
		{"gpt-5.2", "low", false},
		{"gpt-4o", "", false},
		{"o3", "high", false},
		{"my-deployment", "high", false},
	} {
		if got := ChatRefusesTools(tc.model, tc.effort); got != tc.want {
			t.Errorf("ChatRefusesTools(%s, %q) = %v", tc.model, tc.effort, got)
		}
	}
}

// Claude Code probes a model with one token and sends stop sequences, thinking
// switches and default sampling values that OpenAI models may refuse.
func TestEncodeRequestFitsTheModel(t *testing.T) {
	t.Parallel()
	one, sampled := 1, 0.5
	unit := 1.0
	item := &llm.Message{Role: llm.RoleUser, Parts: []llm.Part{{Kind: llm.PartText, Text: "a"}}}
	const input = `"input":[{"type":"message","role":"user","content":[{"type":"input_text","text":"a"}]}],
	  "store":false,"include":["reasoning.encrypted_content"]`
	for name, tc := range map[string]struct {
		req     llm.Request
		want    string
		dropped int
	}{
		"probe": {
			llm.Request{Model: "gpt-6.2-sol", MaxOutputTokens: &one, Stop: []string{"x"}, Temperature: &unit, TopP: &unit,
				Reasoning: &llm.ReasoningConfig{Effort: llm.EffortNone}},
			`{"model":"gpt-6.2-sol","max_output_tokens":16,"reasoning":{"effort":"low"},` + input + `}`, 0,
		},
		"sampling": {
			llm.Request{Model: "gpt-4.1", Temperature: &sampled, TopP: &unit,
				Reasoning: &llm.ReasoningConfig{Effort: llm.EffortHigh, IncludeText: true}},
			`{"model":"gpt-4.1","temperature":0.5,` + input + `}`, 1,
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			tc.req.Items = []llm.Item{item}
			body, dropped, err := Codec{}.EncodeRequest(&tc.req)
			if err != nil {
				t.Fatal(err)
			}
			assertJSON(t, body, tc.want)
			if len(dropped) != tc.dropped {
				t.Errorf("dropped = %v", dropped)
			}
		})
	}
}

func TestDecodeRequestAcceptsCodexHints(t *testing.T) {
	t.Parallel()
	req, err := Codec{}.DecodeRequest([]byte(`{"model":"m","input":"a","client_metadata":{"x":"y"},"text":{"verbosity":"low"}}`))
	if err != nil {
		t.Fatal(err)
	}
	_, dropped, err := Codec{}.EncodeRequest(req)
	if err != nil || len(dropped) != 2 {
		t.Errorf("dropped = %v, %v", dropped, err)
	}
}

func TestEncodeRequestNamesFiles(t *testing.T) {
	t.Parallel()
	for mediaType, want := range map[string]string{"application/pdf": "document.pdf", "text/plain": "document.txt", "": "document.pdf"} {
		got := inputPart(llm.Part{Kind: llm.PartFile, MediaType: mediaType, Data: "QQ=="})
		if got.Filename != want {
			t.Errorf("%q: filename = %q, want %q", mediaType, got.Filename, want)
		}
	}
}

func TestEncodeResponseStopSequence(t *testing.T) {
	t.Parallel()
	body, err := Codec{}.EncodeResponse(nil, &llm.Response{Stop: llm.StopSequence, Sequence: "x"})
	if err != nil {
		t.Fatal(err)
	}
	if got := parse(t, []byte(`{"response":`+string(body)+`}`)).Response.Status; got != "completed" {
		t.Errorf("status = %q", got)
	}
}
