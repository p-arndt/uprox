package responses

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// The tools and the history are shaped like those of Codex.
const customRequest = `{"model":"m","input":[
  {"type":"custom_tool_call","id":"ctc_1","status":"completed","call_id":"c1","name":"apply_patch","input":"a \"b\"\n"},
  {"type":"custom_tool_call_output","call_id":"c1","name":"apply_patch","output":"ok"},
  {"type":"function_call","call_id":"c2","name":"spawn","namespace":"agents","arguments":"{}"},
  {"type":"function_call_output","call_id":"c2","output":"done"}],
 "tools":[
  {"type":"custom","name":"apply_patch","description":"Edits files.","format":{"type":"grammar","syntax":"lark","definition":"start: x"}},
  {"type":"namespace","name":"agents","description":"Sub-agents.","tools":[
    {"type":"function","name":"spawn","description":"Starts one.","strict":false,"parameters":{"type":"object"}}]}],
 "tool_choice":{"type":"custom","name":"apply_patch"}}`

func decodeCustom(t *testing.T) *llm.Request {
	t.Helper()
	req, err := Codec{}.DecodeRequest([]byte(customRequest))
	if err != nil {
		t.Fatal(err)
	}
	return req
}

func TestCustomToolsBecomeFunctions(t *testing.T) {
	t.Parallel()
	body, dropped, err := Codec{}.EncodeRequest(decodeCustom(t))
	if err != nil || len(dropped) > 0 {
		t.Fatal(err, dropped)
	}
	assertJSON(t, body, `{"model":"m","store":false,"include":["reasoning.encrypted_content"],"input":[
	  {"type":"function_call","call_id":"c1","name":"apply_patch","arguments":"{\"input\":\"a \\\"b\\\"\\n\"}"},
	  {"type":"function_call_output","call_id":"c1","output":"ok"},
	  {"type":"function_call","call_id":"c2","name":"agents__spawn","arguments":"{}"},
	  {"type":"function_call_output","call_id":"c2","output":"done"}],
	 "tools":[
	  {"type":"function","name":"apply_patch","strict":false,"parameters":`+customParameters+`,
	   "description":"Edits files.\n\nPass the whole text in the parameter \"input\". The text must match this lark grammar:\nstart: x"},
	  {"type":"function","name":"agents__spawn","strict":false,"parameters":{"type":"object"},
	   "description":"About all tools whose name starts with agents__: Sub-agents.\n\nStarts one."}],
	 "tool_choice":{"type":"function","name":"apply_patch"}}`)
}

func TestCallsComeBackAsDeclared(t *testing.T) {
	t.Parallel()
	const patch = "*** Begin \"Patch\"\n"
	req := decodeCustom(t)
	check := func(name string, r wireResponse) {
		t.Helper()
		if len(r.Output) != 2 {
			t.Fatalf("%s: %+v", name, r.Output)
		}
		custom, member := r.Output[0], r.Output[1]
		if custom.Type != kindCustomCall || custom.Name != "apply_patch" || custom.CallID != "c1" ||
			custom.Input == nil || *custom.Input != patch || custom.Arguments != nil {
			t.Errorf("%s: custom call %+v", name, custom)
		}
		if member.Type != kindFunctionCall || member.Name != "spawn" || member.Namespace != "agents" || *member.Arguments != "{}" || member.Input != nil {
			t.Errorf("%s: call in a namespace %+v", name, member)
		}
		tools, err := json.Marshal(r.Tools)
		if err != nil || !strings.Contains(string(tools), `"type":"namespace"`) || !strings.Contains(string(tools), `"syntax":"lark"`) {
			t.Errorf("%s: tools %s", name, tools)
		}
	}
	args := customArguments(patch)
	body, err := Codec{}.EncodeResponse(req, &llm.Response{Stop: llm.StopTool, Output: []llm.Item{
		&llm.ToolCall{ID: "c1", Name: "apply_patch", Arguments: args}, &llm.ToolCall{ID: "c2", Name: "agents__spawn"},
	}})
	if err != nil {
		t.Fatal(err)
	}
	var buffered wireResponse
	if err := json.Unmarshal(body, &buffered); err != nil {
		t.Fatal(err)
	}
	check("buffered", buffered)

	events := encodeStream(t, req, []llm.Event{
		llm.Start{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c1", Name: "apply_patch"}, llm.Delta{Text: args[:9]}, llm.Delta{Text: args[9:]}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c2", Name: "agents__spawn"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool},
	})
	check("streamed", parse(t, events[len(events)-1].Data).Response)
	var inputs []string
	for _, ev := range events {
		if strings.HasPrefix(ev.Name, "response.custom_tool_call_input.") {
			var in struct{ Delta, Input string }
			if err := json.Unmarshal(ev.Data, &in); err != nil {
				t.Fatal(err)
			}
			inputs = append(inputs, in.Delta+in.Input)
		}
	}
	if len(inputs) != 2 || inputs[0] != patch || inputs[1] != patch {
		t.Errorf("input events %q", inputs)
	}
}

func TestCustomInputSurvivesTheOutputLimit(t *testing.T) {
	t.Parallel()
	for arguments, want := range map[string]string{`{"input":"abc"}`: "abc", `{"input":"ab`: "ab", `{"in`: `{"in`, "{}": "{}"} {
		if got := customInput(arguments); got != want {
			t.Errorf("customInput(%s) = %q, want %q", arguments, got, want)
		}
	}
}
