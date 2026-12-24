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

func TestStopSequence(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	resp, err := codec.DecodeResponse([]byte(`{"type":"message","content":[],"stop_reason":"stop_sequence","stop_sequence":"END"}`))
	if err != nil {
		t.Fatal(err)
	}
	if resp.Stop != llm.StopSequence || resp.Sequence != "END" {
		t.Fatalf("response = %+v", resp)
	}
	body, err := codec.EncodeResponse(&llm.Request{}, resp)
	if err != nil {
		t.Fatal(err)
	}
	const want = `"stop_reason":"stop_sequence","stop_sequence":"END"`
	if !strings.Contains(string(body), want) {
		t.Errorf("body = %s", body)
	}

	events, err := decodeStream(t,
		`{"type":"message_delta","delta":{"stop_reason":"stop_sequence","stop_sequence":"END"},"usage":{}}`,
		`{"type":"message_stop"}`)
	if err != nil {
		t.Fatal(err)
	}
	if want := []llm.Event{llm.Finish{Stop: llm.StopSequence, Sequence: "END"}}; !reflect.DeepEqual(events, want) {
		t.Fatalf("events = %#v", events)
	}
	out := encodeStream(t, events...)
	if got := string(out[0].Data); !strings.Contains(got, `"stop_reason":"stop_sequence"`) || !strings.Contains(got, `"stop_sequence":"END"`) {
		t.Errorf("delta = %s", got)
	}
}

func TestLongCacheWrites(t *testing.T) {
	t.Parallel()
	codec := messages.Codec{}
	resp, err := codec.DecodeResponse([]byte(`{"type":"message","content":[],"usage":{"input_tokens":1,"cache_creation_input_tokens":248,
	 "cache_creation":{"ephemeral_5m_input_tokens":148,"ephemeral_1h_input_tokens":100}}}`))
	if err != nil {
		t.Fatal(err)
	}
	if resp.Usage.CacheWrite != 248 || resp.Usage.CacheWriteLong != 100 {
		t.Fatalf("usage = %+v", resp.Usage)
	}
	body, err := codec.EncodeResponse(&llm.Request{}, resp)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(body), `"cache_creation":{"ephemeral_5m_input_tokens":148,"ephemeral_1h_input_tokens":100}`) {
		t.Errorf("body = %s", body)
	}

	// The split arrives with message_start and survives a message_delta without it.
	events, err := decodeStream(t,
		`{"type":"message_start","message":{"usage":{"cache_creation_input_tokens":10,"cache_creation":{"ephemeral_1h_input_tokens":10}}}}`,
		`{"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}`,
		`{"type":"message_stop"}`)
	if err != nil {
		t.Fatal(err)
	}
	end, ok := events[len(events)-1].(llm.Finish)
	if !ok || end.Usage.CacheWriteLong != 10 {
		t.Errorf("events = %#v", events)
	}
}

func TestToolChanges(t *testing.T) {
	t.Parallel()
	body := `{"model":"m","max_tokens":5,
	 "tools":[{"name":"kept"},{"name":"removed"},{"name":"back"},{"name":"added","defer_loading":true},
	  {"name":"found","defer_loading":true},{"name":"unused","defer_loading":true}],
	 "messages":[
	  {"role":"user","content":"hi"},
	  {"role":"system","content":[
	    {"type":"tool_removal","tool":{"type":"tool_reference","name":"removed"}},
	    {"type":"tool_removal","tool":{"type":"tool_reference","name":"back"}},
	    {"type":"tool_addition","tool":{"type":"tool_reference","name":"added"}},
	    {"type":"tool_addition","tool":{"type":"tool_definition","definition":{"name":"inline","input_schema":{"type":"object"}}}}]},
	  {"role":"assistant","content":[{"type":"tool_use","id":"t","name":"kept","input":{}}]},
	  {"role":"user","content":[{"type":"tool_result","tool_use_id":"t","content":[{"type":"tool_reference","tool_name":"found"}]}]},
	  {"role":"system","content":[{"type":"tool_addition","tool":{"type":"tool_reference","name":"back"}}]}
	 ]}`
	req, err := messages.Codec{}.DecodeRequest([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, tool := range req.Tools {
		names = append(names, tool.Name)
	}
	if want := []string{"kept", "back", "added", "found", "inline"}; !reflect.DeepEqual(names, want) {
		t.Errorf("tools = %v, want %v", names, want)
	}
	if _, err := json.Marshal(req.Tools); err != nil {
		t.Error(err)
	}
}

func TestRejectionsNameWhatClientsMatchOn(t *testing.T) {
	t.Parallel()
	system := func(block string) string {
		return `{"model":"m","max_tokens":5,"messages":[{"role":"user","content":"hi"},{"role":"system","content":[` + block + `]}]}`
	}
	tests := []struct{ name, body, param, message string }{
		{"safeguards", `{"model":"m","max_tokens":5,"safeguards":{},"messages":[{"role":"user","content":"hi"}]}`,
			"safeguards", "safeguards: Extra inputs are not permitted"},
		{"undeclared tool", system(`{"type":"tool_addition","tool":{"type":"tool_reference","name":"x"}}`),
			"messages[1].content[0].tool.name", "tool_addition"},
		{"mcp reference", system(`{"type":"tool_removal","tool":{"type":"mcp_toolset_reference","server_name":"x"}}`),
			"messages[1].content[0].tool.type", "tool_removal"},
		{"no tool", system(`{"type":"tool_removal"}`), "messages[1].content[0].tool", "tool_removal"},
		{"other block", system(`{"type":"mystery_block"}`), "messages[1].content[0].type", "'mystery_block'"},
		{"top-level system", `{"model":"m","max_tokens":5,"system":[{"type":"tool_addition"}],"messages":[{"role":"user","content":"hi"}]}`,
			"system[0].type", "'tool_addition'"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			_, err := messages.Codec{}.DecodeRequest([]byte(tt.body))
			if err == nil {
				t.Fatal("accepted")
			}
			e := apierr.From(err)
			if e.Kind != apierr.InvalidRequest || e.Param != tt.param || !strings.Contains(e.Message, tt.message) {
				t.Errorf("param = %q, message = %q", e.Param, e.Message)
			}
		})
	}
}
