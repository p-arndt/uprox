package gemini_test

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
)

func user(text string) *llm.Message {
	return &llm.Message{Role: llm.RoleUser, Parts: []llm.Part{{Kind: llm.PartText, Text: text}}}
}

func encode(t *testing.T, req *llm.Request) string {
	t.Helper()
	body, _, err := gemini.Codec{}.EncodeRequest(req)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

func TestEncodeRequestToolLoop(t *testing.T) {
	t.Parallel()
	got := encode(t, &llm.Request{
		Model: "gemini-4-neon",
		Items: []llm.Item{
			&llm.Message{Role: llm.RoleSystem, Parts: []llm.Part{{Text: "be brief"}}},
			user("weather?"),
			&llm.Reasoning{Blob: &llm.Blob{Origin: llm.FormatMessages, Data: "foreign"}},
			&llm.ToolCall{ID: "a", Name: "weather", Arguments: `{"city":"Paris"}`},
			&llm.ToolCall{ID: "b", Name: "weather", Arguments: ""},
			&llm.ToolResult{CallID: "a", Parts: []llm.Part{{Text: `{"c":1}`}}},
			&llm.ToolResult{CallID: "b", Error: true, Parts: []llm.Part{{Text: "boom"}}},
		},
	})
	want := `{"systemInstruction":{"parts":[{"text":"be brief"}]},"contents":[` +
		`{"role":"user","parts":[{"text":"weather?"}]},` +
		`{"role":"model","parts":[{"thoughtSignature":"skip_thought_signature_validator","functionCall":{"id":"a","name":"weather","args":{"city":"Paris"}}},` +
		`{"functionCall":{"id":"b","name":"weather","args":{}}}]},` +
		`{"role":"user","parts":[{"functionResponse":{"id":"a","name":"weather","response":{"c":1}}},` +
		`{"functionResponse":{"id":"b","name":"weather","response":{"error":"boom"}}}]}]}`
	if got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

func TestEncodeRequestSignatures(t *testing.T) {
	t.Parallel()
	sig := func(s string) *llm.Reasoning {
		return &llm.Reasoning{Blob: &llm.Blob{Origin: llm.FormatGemini, Data: s}}
	}
	call := &llm.ToolCall{ID: "a", Name: "f", Arguments: "{}"}
	result := &llm.ToolResult{CallID: "a", Parts: []llm.Part{{Text: "ok"}}}
	answer := &llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{{Text: "done"}}}

	tests := []struct {
		name  string
		model string
		items []llm.Item
		want  []string
		not   string
	}{
		{"on call", "gemini-4-neon", []llm.Item{user("q"), sig("S1"), call, result},
			[]string{`"thoughtSignature":"S1","functionCall"`}, "skip_thought"},
		{"on text", "gemini-4-neon", []llm.Item{user("q"), sig("S2"), answer, user("next")},
			[]string{`{"text":"done","thoughtSignature":"S2"}`}, "skip_thought"},
		{"trailing", "gemini-4-neon", []llm.Item{user("q"), answer, sig("S3"), user("next")},
			[]string{`{"text":"done"},{"text":"","thoughtSignature":"S3"}]},{"role":"user"`}, "skip_thought"},
		{"earlier turns are not validated", "gemini-4-neon",
			[]llm.Item{user("q"), call, result, answer, user("next")}, nil, "skip_thought"},
		{"2.5 needs none", "gemini-2.5-pro", []llm.Item{user("q"), call, result}, nil, "skip_thought"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := encode(t, &llm.Request{Model: tt.model, Items: tt.items})
			for _, w := range tt.want {
				if !strings.Contains(got, w) {
					t.Errorf("missing %s in %s", w, got)
				}
			}
			if tt.not != "" && strings.Contains(got, tt.not) {
				t.Errorf("unexpected %s in %s", tt.not, got)
			}
		})
	}
}

func TestEncodeRequestConfig(t *testing.T) {
	t.Parallel()
	budget := func(n int) *llm.ReasoningConfig { return &llm.ReasoningConfig{BudgetTokens: &n} }
	effort := func(e llm.Effort) *llm.ReasoningConfig { return &llm.ReasoningConfig{Effort: e} }
	tests := []struct {
		model     string
		reasoning *llm.ReasoningConfig
		want      string
	}{
		{"gemini-4-carbon", effort(llm.EffortNone), `"thinkingLevel":"low"`},
		{"gemini-helium", effort(llm.EffortNone), `"thinkingLevel":"minimal"`},
		{"gemini-4-neon", effort(llm.EffortMax), `"thinkingLevel":"xhigh"`},
		{"gemini-3.8-flash", effort(llm.EffortXHigh), `"thinkingLevel":"high"`},
		{"gemini-3-pro-preview", effort(llm.EffortMedium), `"thinkingLevel":"low"`},
		{"gemini-helium", budget(5000), `"thinkingLevel":"medium"`},
		{"gemini-2.5-pro", effort(llm.EffortNone), `"thinkingBudget":128`},
		{"gemini-2.5-flash", effort(llm.EffortNone), `"thinkingBudget":0`},
		{"gemini-2.5-flash", effort(llm.EffortMax), `"thinkingBudget":24576`},
		{"gemini-2.5-flash", budget(-1), `"thinkingBudget":-1`},
	}
	for _, tt := range tests {
		got := encode(t, &llm.Request{Model: tt.model, Items: []llm.Item{user("q")}, Reasoning: tt.reasoning})
		if !strings.Contains(got, tt.want) {
			t.Errorf("%s: want %s in %s", tt.model, tt.want, got)
		}
	}
}

func TestEncodeRequestToolsSchemaAndMedia(t *testing.T) {
	t.Parallel()
	yes := true
	seed := int64(7)
	body, dropped, err := gemini.Codec{}.EncodeRequest(&llm.Request{
		Model: "gemini-4-neon",
		Items: []llm.Item{&llm.Message{Role: llm.RoleUser, Parts: []llm.Part{
			{Kind: llm.PartImage, URL: "data:image/png;base64,AAAA"},
			{Kind: llm.PartFile, URL: "https://example.com/a.pdf", Filename: "a.pdf"},
		}}},
		Tools:      []llm.Tool{{Name: "f", Parameters: json.RawMessage(`{"type":"object","additionalProperties":false}`), Strict: &yes}},
		ToolChoice: llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: "f"},
		Output:     &llm.OutputFormat{Schema: json.RawMessage(`{"type":"object"}`)},
		Seed:       &seed,
		Hints:      []string{"metadata"},
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`{"inlineData":{"mimeType":"image/png","data":"AAAA"}}`,
		`{"fileData":{"fileUri":"https://example.com/a.pdf"}}`,
		`"parametersJsonSchema":{"type":"object","additionalProperties":false}`,
		`"toolConfig":{"functionCallingConfig":{"mode":"ANY","allowedFunctionNames":["f"]}}`,
		`"responseMimeType":"application/json","responseJsonSchema":{"type":"object"}`,
		`"seed":7`,
	} {
		if !strings.Contains(string(body), want) {
			t.Errorf("missing %s in %s", want, body)
		}
	}
	if want := []string{"filename", "metadata", "strict"}; !slices.Equal(dropped, want) {
		t.Errorf("dropped = %v, want %v", dropped, want)
	}
}

func TestEncodeRequestRejects(t *testing.T) {
	t.Parallel()
	no := false
	big := int64(1) << 40
	items := []llm.Item{user("q")}
	tests := []struct {
		param string
		req   llm.Request
	}{
		{"parallel_tool_calls", llm.Request{Items: items, ParallelToolCalls: &no, Tools: []llm.Tool{{Name: "f"}}}},
		{"input", llm.Request{Items: []llm.Item{&llm.ToolResult{CallID: "x"}}}},
		{"input", llm.Request{Items: []llm.Item{&llm.ToolCall{ID: "x", Name: "f", Arguments: "[1]"}}}},
		{"input", llm.Request{}},
		{"seed", llm.Request{Items: items, Seed: &big}},
		{"stop", llm.Request{Items: items, Stop: []string{"1", "2", "3", "4", "5", "6"}}},
		{"tool_choice", llm.Request{Items: items, ToolChoice: llm.ToolChoice{Mode: llm.ToolChoiceRequired}}},
	}
	for _, tt := range tests {
		_, _, err := gemini.Codec{}.EncodeRequest(&tt.req)
		e, ok := errors.AsType[*apierr.Error](err)
		if !ok || e.Param != tt.param {
			t.Errorf("%s: got %v", tt.param, err)
		}
	}
}
