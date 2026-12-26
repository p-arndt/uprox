package messages_test

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
)

func ptr[T any](v T) *T { return &v }

func user(text string) *llm.Message {
	return &llm.Message{Role: llm.RoleUser, Parts: []llm.Part{{Kind: llm.PartText, Text: text}}}
}

func signed(text, sig string) *llm.Reasoning {
	return &llm.Reasoning{Text: text, Blob: &llm.Blob{Origin: llm.FormatMessages, Data: sig}}
}

func encode(t *testing.T, req *llm.Request) (map[string]any, []string) {
	t.Helper()
	body, dropped, err := messages.Codec{}.EncodeRequest(req)
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(body, &out); err != nil {
		t.Fatal(err)
	}
	return out, dropped
}

func compact(t *testing.T, v any) string {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestEncodeParallelToolConversation(t *testing.T) {
	t.Parallel()
	out, dropped := encode(t, &llm.Request{
		Model:           "claude-opus-5-6",
		MaxOutputTokens: ptr(1000),
		Seed:            ptr(int64(1)),
		Hints:           []string{"metadata"},
		Items: []llm.Item{
			&llm.Message{Role: llm.RoleSystem, Parts: []llm.Part{{Text: "sys"}}},
			user("go"),
			&llm.Reasoning{Text: "foreign", Blob: &llm.Blob{Origin: llm.FormatResponses, Data: "enc"}},
			signed("plan", "sig"),
			&llm.Reasoning{Blob: &llm.Blob{Origin: llm.FormatMessages, Kind: "redacted", Data: "r"}},
			&llm.ToolCall{ID: "call.1", Name: "a", Arguments: `{"x":1}`},
			&llm.ToolCall{ID: "call.2", Name: "b"},
			&llm.ToolResult{CallID: "call.1", Parts: []llm.Part{{Text: "A"}}},
			&llm.Message{Role: llm.RoleSystem, Parts: []llm.Part{{Text: "later"}}},
			&llm.ToolResult{CallID: "call.2", Error: true},
		},
	})
	want := `[{"content":[{"text":"go","type":"text"}],"role":"user"},` +
		`{"content":[{"signature":"sig","thinking":"plan","type":"thinking"},{"data":"r","type":"redacted_thinking"},` +
		`{"id":"call_1","input":{"x":1},"name":"a","type":"tool_use"},{"id":"call_2","input":{},"name":"b","type":"tool_use"}],"role":"assistant"},` +
		`{"content":[{"content":[{"text":"A","type":"text"}],"tool_use_id":"call_1","type":"tool_result"},` +
		`{"is_error":true,"tool_use_id":"call_2","type":"tool_result"},{"text":"later","type":"text"}],"role":"user"}]`
	if got := compact(t, out["messages"]); got != want {
		t.Errorf("messages = %s", got)
	}
	if got := compact(t, out["system"]); got != `[{"text":"sys","type":"text"}]` {
		t.Errorf("system = %s", got)
	}
	if !reflect.DeepEqual(dropped, []string{"metadata", "seed"}) {
		t.Errorf("dropped = %v", dropped)
	}
}

func TestEncodeThinking(t *testing.T) {
	t.Parallel()
	call := &llm.ToolCall{ID: "c", Name: "f", Arguments: "{}"}
	result := &llm.ToolResult{CallID: "c"}
	simple := []llm.Item{user("q")}
	tests := []struct {
		name, model      string
		reasoning        llm.ReasoningConfig
		items            []llm.Item
		maxTokens        int
		thinking, effort string
		dropped          bool
	}{
		{"adaptive", "claude-opus-5-6", llm.ReasoningConfig{Effort: llm.EffortXHigh, IncludeText: true}, simple, 100,
			`{"display":"summarized","type":"adaptive"}`, "xhigh", false},
		{"adaptive from budget", "claude-opus-4-8", llm.ReasoningConfig{BudgetTokens: ptr(20000)}, simple, 100, `{"type":"adaptive"}`, "high", false},
		{"none on always-on model", "claude-opus-5-6", llm.ReasoningConfig{Effort: llm.EffortNone}, simple, 100, "null", "low", false},
		{"none on default-on model", "claude-sonnet-5", llm.ReasoningConfig{Effort: llm.EffortNone}, simple, 100, `{"type":"disabled"}`, "", false},
		{"none on sonnet 5.5", "claude-sonnet-5-5", llm.ReasoningConfig{Effort: llm.EffortNone}, simple, 100, `{"type":"between_tools"}`, "", false},
		{"budget from effort", "claude-haiku-4-5-20251001", llm.ReasoningConfig{Effort: llm.EffortHigh}, simple, 64000,
			`{"budget_tokens":16000,"type":"enabled"}`, "", false},
		{"budget below max_tokens", "claude-haiku-4-5", llm.ReasoningConfig{Effort: llm.EffortMax}, simple, 2000,
			`{"budget_tokens":1999,"type":"enabled"}`, "", false},
		{"budget raised to minimum", "claude-sonnet-4-6", llm.ReasoningConfig{BudgetTokens: ptr(10)}, simple, 5000,
			`{"budget_tokens":1024,"type":"enabled"}`, "", false},
		{"no room for a budget", "claude-haiku-4-5", llm.ReasoningConfig{Effort: llm.EffortLow}, simple, 1024, "null", "", true},
		{"tool loop without thinking", "claude-haiku-4-5", llm.ReasoningConfig{Effort: llm.EffortLow},
			[]llm.Item{user("q"), call, result, user("note")}, 9000, "null", "", true},
		{"tool loop with thinking", "claude-haiku-4-5", llm.ReasoningConfig{Effort: llm.EffortLow},
			[]llm.Item{user("q"), signed("t", "s"), call, result, call, result}, 9000, `{"budget_tokens":4000,"type":"enabled"}`, "", false},
		{"finished loop", "claude-haiku-4-5", llm.ReasoningConfig{Effort: llm.EffortLow},
			[]llm.Item{user("q"), call, result, &llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{{Text: "a"}}}, user("next")}, 9000,
			`{"budget_tokens":4000,"type":"enabled"}`, "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			out, dropped := encode(t, &llm.Request{Model: tt.model, MaxOutputTokens: &tt.maxTokens, Reasoning: &tt.reasoning, Items: tt.items})
			if got := compact(t, out["thinking"]); got != tt.thinking {
				t.Errorf("thinking = %s, want %s", got, tt.thinking)
			}
			effort := ""
			if cfg, ok := out["output_config"].(map[string]any); ok {
				effort, _ = cfg["effort"].(string)
			}
			if effort != tt.effort {
				t.Errorf("effort = %q, want %q", effort, tt.effort)
			}
			if got := len(dropped) > 0; got != tt.dropped {
				t.Errorf("dropped = %v", dropped)
			}
		})
	}
}

func TestEncodeSamplingAndLimits(t *testing.T) {
	t.Parallel()
	low := &llm.ReasoningConfig{Effort: llm.EffortLow}
	tools := []llm.Tool{{Name: "f"}}
	tests := []struct {
		name, param, want string
		req               llm.Request
	}{
		{"defaults are left out", "", "", llm.Request{Model: "claude-opus-5-6", Temperature: ptr(1.0), TopP: ptr(0.99)}},
		{"new model temperature", "temperature", "", llm.Request{Model: "claude-opus-4-7", Temperature: ptr(0.2)}},
		{"new model top_p", "top_p", "", llm.Request{Model: "claude-opus-5-6", TopP: ptr(0.5)}},
		{"old model temperature", "", `"temperature":0.2`, llm.Request{Model: "claude-haiku-4-5", Temperature: ptr(0.2)}},
		{"old model with thinking", "temperature", "", llm.Request{Model: "claude-haiku-4-5", Temperature: ptr(0.2), Reasoning: low}},
		{"above range", "temperature", "", llm.Request{Model: "claude-haiku-4-5", Temperature: ptr(1.5)}},
		{"both", "top_p", "", llm.Request{Model: "claude-haiku-4-5", Temperature: ptr(0.2), TopP: ptr(0.5)}},
		{"forced tool", "tool_choice", "", llm.Request{Model: "claude-opus-5-6", Tools: tools, ToolChoice: llm.ToolChoice{Mode: llm.ToolChoiceRequired}}},
		{"forced tool while budgeted", "tool_choice", "", llm.Request{Model: "claude-haiku-4-5", Tools: tools, Reasoning: low, ToolChoice: llm.ToolChoice{Mode: llm.ToolChoiceRequired}}},
		{"forced tool", "", `"tool_choice":{"type":"tool","name":"f"}`, llm.Request{Model: "claude-opus-4-8", Tools: tools, ToolChoice: llm.ToolChoice{Mode: llm.ToolChoiceTool, Name: "f"}}},
		{"serial tools", "", `"tool_choice":{"type":"auto","disable_parallel_tool_use":true}`, llm.Request{Model: "claude-opus-5-6", Tools: tools, ParallelToolCalls: ptr(false)}},
		{"strict tool", "", `"input_schema":{"type":"object","properties":{}},"strict":true`, llm.Request{Model: "claude-opus-5-6", Tools: []llm.Tool{{Name: "f", Strict: ptr(true)}}}},
		{"schema output", "", `"output_config":{"format":{"type":"json_schema","schema":{"type":"object"}}}`, llm.Request{Model: "claude-opus-5-6", Output: &llm.OutputFormat{Schema: json.RawMessage(`{"type":"object"}`)}}},
		{"json mode", "", `"system":[{"type":"text","text":"Answer with one valid JSON object`, llm.Request{Model: "claude-opus-5-6", Output: &llm.OutputFormat{}}},
		{"bad arguments", "arguments", "", llm.Request{Model: "claude-opus-5-6", Items: []llm.Item{&llm.ToolCall{ID: "a", Name: "f", Arguments: "[1]"}}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			tt.req.MaxOutputTokens = ptr(8000)
			body, _, err := messages.Codec{}.EncodeRequest(&tt.req)
			if tt.param != "" {
				if e := apierr.From(err); err == nil || e.Param != tt.param {
					t.Fatalf("err = %v, want param %q", err, tt.param)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(string(body), tt.want) || (tt.want == "" && strings.Contains(string(body), "temperature")) {
				t.Errorf("body = %s, want %s", body, tt.want)
			}
		})
	}
}

func TestEncodeNeedsMaxOutputTokens(t *testing.T) {
	t.Parallel()
	_, _, err := messages.Codec{}.EncodeRequest(&llm.Request{Model: "claude-opus-5-6"})
	if apierr.From(err).Kind != apierr.Internal || err == nil {
		t.Errorf("err = %v", err)
	}
}

// A client that speaks another format sends history back through the client
// decoder; the signature must survive the trip to Anthropic unchanged.
func TestThinkingRoundTrip(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	upstream := `{"type":"message","id":"msg_1","model":"claude-opus-5-6","stop_reason":"tool_use","content":[
	 {"type":"thinking","thinking":"hm","signature":"s1"},{"type":"redacted_thinking","data":"r1"},
	 {"type":"tool_use","id":"toolu_1","name":"f","input":{}}],
	 "usage":{"input_tokens":1,"output_tokens":2}}`
	resp, err := codec.DecodeResponse([]byte(upstream))
	if err != nil {
		t.Fatal(err)
	}
	out, err := codec.EncodeResponse(&llm.Request{}, resp)
	if err != nil {
		t.Fatal(err)
	}
	var answer struct{ Content json.RawMessage }
	if err := json.Unmarshal(out, &answer); err != nil {
		t.Fatal(err)
	}
	next := `{"model":"claude-opus-5-6","max_tokens":100,"messages":[{"role":"assistant","content":` + string(answer.Content) +
		`},{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_1"}]}]}`
	req, err := codec.DecodeRequest([]byte(next))
	if err != nil {
		t.Fatal(err)
	}
	body, _, err := codec.EncodeRequest(req)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`{"type":"thinking","thinking":"hm","signature":"s1"}`, `{"type":"redacted_thinking","data":"r1"}`} {
		if !strings.Contains(string(body), want) {
			t.Errorf("body = %s, want %s", body, want)
		}
	}
}

func TestForeignReasoningKeepsItsOrigin(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	for _, blob := range []*llm.Blob{{Origin: llm.FormatResponses, Data: "enc"}, nil} {
		out, err := codec.EncodeResponse(&llm.Request{}, &llm.Response{Output: []llm.Item{&llm.Reasoning{Text: "t", Blob: blob}}})
		if err != nil {
			t.Fatal(err)
		}
		var answer struct{ Content []struct{ Signature string } }
		if err := json.Unmarshal(out, &answer); err != nil || len(answer.Content) != 1 {
			t.Fatalf("answer = %s", out)
		}
		got := llm.UnwrapBlob(answer.Content[0].Signature, llm.FormatMessages)
		if got == nil {
			t.Fatal("reasoning without a signature")
		}
		if _, native := got.For(llm.FormatMessages); native {
			t.Errorf("foreign reasoning decoded as Anthropic state: %+v", got)
		}
	}
}
