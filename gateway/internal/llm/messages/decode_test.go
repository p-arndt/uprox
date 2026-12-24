package messages_test

import (
	"reflect"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/messages"
)

const claudeCode = `{
 "model":"gpt-6.2-sol","max_tokens":32000,"stream":true,
 "system":[{"type":"text","text":"You are Claude Code.","cache_control":{"type":"ephemeral"}}],
 "metadata":{"user_id":"u"},"service_tier":"auto",
 "context_management":{"edits":[{"type":"clear_thinking_20251015"}]},
 "thinking":{"type":"adaptive","display":"summarized"},
 "output_config":{"effort":"high"},
 "tools":[{"name":"Read","description":"Read a file","input_schema":{"type":"object"},"cache_control":{"type":"ephemeral"}}],
 "tool_choice":{"type":"auto","disable_parallel_tool_use":true},
 "messages":[
  {"role":"user","content":"read both"},
  {"role":"assistant","content":[
    {"type":"thinking","thinking":"two reads","signature":"sig"},
    {"type":"redacted_thinking","data":"opaque"},
    {"type":"text","text":"ok","citations":[{"type":"char_location"}]},
    {"type":"tool_use","id":"toolu_1","name":"Read","input":{"p":"a"}},
    {"type":"tool_use","id":"toolu_2","name":"Read","input":{}}]},
  {"role":"user","content":[
    {"type":"tool_result","tool_use_id":"toolu_1","content":"A"},
    {"type":"tool_result","tool_use_id":"toolu_2","is_error":true,"content":[
      {"type":"text","text":"no"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"eA=="}}]},
    {"type":"text","text":"go on","cache_control":{"type":"ephemeral"}},
    {"type":"image","source":{"type":"url","url":"https://example.com/a.png"}},
    {"type":"document","title":"n.txt","source":{"type":"text","media_type":"text/plain","data":"hi"}}]},
  {"role":"system","content":"be brief"}
 ]}`

func TestDecodeClaudeCodeRequest(t *testing.T) {
	t.Parallel()
	req, err := messages.Codec{}.DecodeRequest([]byte(claudeCode))
	if err != nil {
		t.Fatal(err)
	}
	wantHints := []string{"context_management", "metadata", "service_tier", "cache_control", "citations"}
	if !reflect.DeepEqual(req.Hints, wantHints) {
		t.Errorf("hints = %v, want %v", req.Hints, wantHints)
	}
	if want := (&llm.ReasoningConfig{Effort: llm.EffortHigh, IncludeText: true}); !reflect.DeepEqual(req.Reasoning, want) {
		t.Errorf("reasoning = %+v", req.Reasoning)
	}
	if req.ParallelToolCalls == nil || *req.ParallelToolCalls || req.ToolChoice.Mode != llm.ToolChoiceAuto {
		t.Errorf("tool choice = %+v parallel = %v", req.ToolChoice, req.ParallelToolCalls)
	}
	var kinds []string
	for _, item := range req.Items {
		kinds = append(kinds, reflect.TypeOf(item).Elem().Name())
	}
	want := []string{"Message", "Message", "Reasoning", "Reasoning", "Message", "ToolCall", "ToolCall", "ToolResult", "ToolResult", "Message", "Message"}
	if !reflect.DeepEqual(kinds, want) {
		t.Fatalf("items = %v", kinds)
	}
	redacted := req.Items[3].(*llm.Reasoning).Blob
	if redacted.Kind != "redacted" || redacted.Data != "opaque" {
		t.Errorf("redacted = %+v", redacted)
	}
	if res := req.Items[8].(*llm.ToolResult); !res.Error || len(res.Parts) != 2 || res.Parts[1].Kind != llm.PartImage {
		t.Errorf("result = %+v", res)
	}
	if parts := req.Items[9].(*llm.Message).Parts; len(parts) != 3 || parts[2].Data != "aGk=" || parts[2].Filename != "n.txt" {
		t.Errorf("parts = %+v", parts)
	}
}

func TestDecodeRejects(t *testing.T) {
	t.Parallel()
	const msg = `"messages":[{"role":"user","content":"hi"}]`
	tests := []struct{ name, body, param string }{
		{"server tool", `{"model":"m","max_tokens":1,` + msg + `,"tools":[{"name":"a"},{"type":"web_search_20250305","name":"web_search"}]}`, "tools[1]"},
		{"unknown field", `{"model":"m","max_tokens":1,"container":"c",` + msg + `}`, "container"},
		{"top_k", `{"model":"m","max_tokens":1,"top_k":5,` + msg + `}`, "top_k"},
		{"no max_tokens", `{"model":"m",` + msg + `}`, "max_tokens"},
		{"no model", `{"max_tokens":1,` + msg + `}`, "model"},
		{"empty messages", `{"model":"m","max_tokens":1,"messages":[]}`, "messages"},
		{"bad role", `{"model":"m","max_tokens":1,"messages":[{"role":"tool","content":"x"}]}`, "messages[0].role"},
		{"bad input", `{"model":"m","max_tokens":1,"messages":[{"role":"assistant","content":[{"type":"tool_use","id":"a","name":"b","input":[1]}]}]}`, "messages[0].content[0].input"},
		{"null content", `{"model":"m","max_tokens":1,"messages":[{"role":"user","content":null}]}`, "messages[0].content"},
		{"file source", `{"model":"m","max_tokens":1,"messages":[{"role":"user","content":[{"type":"image","source":{"type":"file","file_id":"f"}}]}]}`, "messages[0].content[0].source"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			_, err := messages.Codec{}.DecodeRequest([]byte(tt.body))
			e := apierr.From(err)
			if err == nil || e.Kind != apierr.InvalidRequest || e.Param != tt.param {
				t.Errorf("err = %v, param = %q, want %q", err, e.Param, tt.param)
			}
		})
	}
}

func TestDecodeNullFieldsAreIgnored(t *testing.T) {
	t.Parallel()
	body := `{"model":"m","max_tokens":5,"future":null,"thinking":{"type":"enabled","budget_tokens":2000},"messages":[{"role":"user","content":"hi"}]}`
	req, err := messages.Codec{}.DecodeRequest([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	if r := req.Reasoning; r == nil || *r.BudgetTokens != 2000 || !r.IncludeText {
		t.Errorf("reasoning = %+v", r)
	}
}
