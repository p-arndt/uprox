package httpapi_test

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

const (
	responsesAnswer = `{"id":"r","object":"response","status":"completed","model":"gpt-6","new_field":1.0,"output":[{"type":"message","id":"m","role":"assistant","status":"completed","content":[{"type":"output_text","text":"ANSWERMARKER","annotations":[]}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}`
	chatAnswer      = `{"id":"c","object":"chat.completion","model":"gpt-6","choices":[{"index":0,"message":{"role":"assistant","content":"ANSWERMARKER"},"finish_reason":"stop"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}`
	messagesAnswer  = `{"id":"m","type":"message","role":"assistant","model":"claude-opus","content":[{"type":"text","text":"ANSWERMARKER"}],"stop_reason":"end_turn","usage":{"input_tokens":10,"output_tokens":5}}`
	geminiAnswer    = `{"candidates":[{"content":{"role":"model","parts":[{"text":"ANSWERMARKER"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5}}`

	chatStream = ": hello\n\n" +
		`data: {"id":"c","object":"chat.completion.chunk","model":"gpt-6","choices":[{"index":0,"delta":{"role":"assistant","content":"ANSWERMARKER"},"finish_reason":null}],"usage":null}` + "\r\n\r\n" +
		`data: {"id":"c","object":"chat.completion.chunk","model":"gpt-6","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}` + "\n\n"
	chatUsageChunk = `data: {"id":"c","object":"chat.completion.chunk","model":"gpt-6","choices":[],"usage":{"prompt_tokens":10,"completion_tokens":5}}` + "\n\n"
	chatDone       = "data: [DONE]\n\n"

	messagesStream = "event: message_start\n" + `data: {"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"claude-opus","content":[],"stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}` + "\n\n" +
		"event: content_block_start\n" + `data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}` + "\n\n" +
		"event: content_block_delta\n" + `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ANSWERMARKER"}}` + "\n\n" +
		"event: content_block_stop\n" + `data: {"type":"content_block_stop","index":0}` + "\n\n" +
		"event: message_delta\n" + `data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}` + "\n\n" +
		"event: message_stop\n" + `data: {"type":"message_stop"}` + "\n\n"

	responsesStream = "event: response.created\n" + `data: {"type":"response.created","sequence_number":0,"response":{"id":"r","object":"response","status":"in_progress","model":"gpt-6","output":[],"usage":null}}` + "\n\n" +
		"event: response.output_item.added\n" + `data: {"type":"response.output_item.added","sequence_number":1,"output_index":0,"item":{"type":"message","id":"m","role":"assistant","status":"in_progress","content":[]}}` + "\n\n" +
		"event: response.content_part.added\n" + `data: {"type":"response.content_part.added","sequence_number":2,"item_id":"m","output_index":0,"content_index":0,"part":{"type":"output_text","text":"","annotations":[]}}` + "\n\n" +
		"event: response.output_text.delta\n" + `data: {"type":"response.output_text.delta","sequence_number":3,"item_id":"m","output_index":0,"content_index":0,"delta":"ANSWERMARKER"}` + "\n\n" +
		"event: response.output_item.done\n" + `data: {"type":"response.output_item.done","sequence_number":4,"output_index":0,"item":{"type":"message","id":"m","role":"assistant","status":"completed","content":[{"type":"output_text","text":"ANSWERMARKER","annotations":[]}]}}` + "\n\n" +
		"event: response.completed\n" + `data: {"type":"response.completed","sequence_number":5,"response":{"id":"r","object":"response","status":"completed","model":"gpt-6","output":[{"type":"message","id":"m","role":"assistant","status":"completed","content":[{"type":"output_text","text":"ANSWERMARKER","annotations":[]}]}],"usage":{"input_tokens":10,"output_tokens":5,"total_tokens":15}}}` + "\n\n"

	geminiStream = `data: {"candidates":[{"content":{"role":"model","parts":[{"text":"ANSWERMARKER"}]}}],"usageMetadata":{"promptTokenCount":10}}` + "\r\n\r\n" +
		`data: {"candidates":[{"content":{"role":"model","parts":[{"text":""}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":5}}` + "\r\n\r\n"
)

// before cuts a stream at a mark.
func before(stream, mark string) string {
	head, _, _ := strings.Cut(stream, mark)
	return head
}

// ten input tokens at $1000 and five output tokens at $2000 per million
const answerCost = 20 * domain.Dollar / 1000

func checkBilled(t *testing.T, rec domain.RequestRecord) {
	t.Helper()
	if rec.Status != domain.StatusOK || rec.Cost == nil || *rec.Cost != answerCost {
		t.Errorf("record: status %s, cost %v, usage %+v, detail %q", rec.Status, rec.Cost, rec.Usage, rec.Detail)
	}
}

func TestPassthrough(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, route, model, body, answer, host, path, auth string
	}{
		{"responses", "/v1/responses", "gpt-6", `{ "input" : "PROMPTMARKER", "model":"MODEL","unknown":[1.50] }`, responsesAnswer, "api.openai.com", "/v1/responses", "Authorization"},
		{"chat", "/v1/chat/completions", "openai/gpt-6", `{"model" : "MODEL","messages":[{"role":"user","content":"PROMPTMARKER"}]}`, chatAnswer, "api.openai.com", "/v1/chat/completions", "Authorization"},
		{"messages", "/v1/messages", "claude-opus", `{"max_tokens":9,"model":"MODEL","messages":[{"role":"user","content":"PROMPTMARKER"}]}`, messagesAnswer, "api.anthropic.com", "/v1/messages", "X-Api-Key"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", tt.answer)
			got := h.do(http.MethodPost, tt.route, strings.Replace(tt.body, "MODEL", tt.model, 1), map[string]string{
				"X-Api-Key": clientToken, "X-Goog-Api-Key": clientToken, "Cookie": "session=" + clientToken,
				"X-Custom": "1", "Anthropic-Beta": "beta-1", "Openai-Beta": "beta-2",
			})
			if got.status != http.StatusOK || got.body != tt.answer {
				t.Fatalf("answer changed: %d %s", got.status, got.body)
			}
			if got.header.Get("Set-Cookie") != "" || got.header.Get("X-Request-Id") != "provider-request" ||
				!strings.HasPrefix(got.header.Get("X-Uprox-Request-Id"), "req_") {
				t.Errorf("headers: %v", got.header)
			}
			up := h.requests()[0]
			_, bare, slug := strings.Cut(tt.model, "/")
			if !slug {
				bare = tt.model
			}
			if up.host != tt.host || up.path != tt.path || up.body != strings.Replace(tt.body, "MODEL", bare, 1) {
				t.Errorf("provider got %s%s %s", up.host, up.path, up.body)
			}
			if !strings.Contains(up.header.Get(tt.auth), providerKey) {
				t.Error("the provider key is missing")
			}
			for _, name := range []string{"Cookie", "X-Custom", "X-Goog-Api-Key"} {
				if up.header.Get(name) != "" {
					t.Errorf("%s was forwarded", name)
				}
			}
			anthropic := tt.name == "messages"
			if (up.header.Get("Anthropic-Beta") != "") != anthropic || (up.header.Get("Openai-Beta") != "") == anthropic {
				t.Errorf("beta headers: %v", up.header)
			}
			rec := h.lastRecord()
			checkBilled(t, rec)
			if rec.Translated || rec.Model != bare || rec.RequestedModel != tt.model || rec.Route != tt.route {
				t.Errorf("record %+v", rec)
			}
		})
	}
}

func bodyFor(route, model, extra string) string {
	switch route {
	case "/v1/responses":
		return `{"model":"` + model + `","input":"PROMPTMARKER"` + extra + `}`
	case "/v1/messages":
		return `{"model":"` + model + `","max_tokens":50,"messages":[{"role":"user","content":"PROMPTMARKER"}]` + extra + `}`
	}
	return `{"model":"` + model + `","messages":[{"role":"user","content":"PROMPTMARKER"}]` + extra + `}`
}

func TestTranslation(t *testing.T) {
	t.Parallel()
	providers := []struct{ model, path, answer, stream string }{
		{"gpt-6", "/v1/responses", responsesAnswer, responsesStream},
		{"claude-opus", "/v1/messages", messagesAnswer, messagesStream},
		{"gemini-pro", "/v1beta/models/gemini-pro:", geminiAnswer, geminiStream},
		{"llama", "/v1/chat/completions", chatAnswer, chatStream + chatUsageChunk + chatDone},
	}
	clients := []struct{ route, answerSign, streamSign string }{
		{"/v1/responses", `"object":"response"`, "event: response.completed"},
		{"/v1/messages", `"type":"message"`, "event: message_stop"},
		{"/v1/chat/completions", `"object":"chat.completion"`, "data: [DONE]"},
	}
	for _, p := range providers {
		for _, c := range clients {
			native := p.path == c.route || p.model == "gpt-6" && c.route == "/v1/chat/completions"
			if native {
				continue
			}
			for _, stream := range []bool{false, true} {
				name := strings.TrimPrefix(c.route, "/v1/") + " to " + p.model
				extra, body, kind, sign := "", p.answer, "application/json", c.answerSign
				if stream {
					name += " streamed"
					extra, body, kind, sign = `,"stream":true`, p.stream, "text/event-stream", c.streamSign
				}
				t.Run(name, func(t *testing.T) {
					t.Parallel()
					h := newHarness(t)
					if p.model == "llama" {
						h.snap.Prices["llama"] = h.snap.Prices["gpt-"]
					}
					h.answers(http.StatusOK, kind, body)
					got := h.post(c.route, bodyFor(c.route, p.model, extra))
					if got.status != http.StatusOK || !strings.Contains(got.body, answer) || !strings.Contains(got.body, sign) {
						t.Fatalf("%d %s", got.status, got.body)
					}
					if !strings.HasPrefix(got.header.Get("Content-Type"), kind) {
						t.Errorf("content type %q", got.header.Get("Content-Type"))
					}
					if up := h.requests()[0]; !strings.HasPrefix(up.path, p.path) || !strings.Contains(up.body, prompt) {
						t.Errorf("provider got %s %s", up.path, up.body)
					}
					rec := h.lastRecord()
					checkBilled(t, rec)
					if !rec.Translated || rec.Streamed != stream {
						t.Errorf("record %+v", rec)
					}
				})
			}
		}
	}
}

func TestJSONModeWithoutASchema(t *testing.T) {
	t.Parallel()
	const fenced = "```json\\n{\\\"a\\\":\\\"ANSWERMARKER\\\"}\\n```"
	const clean = `{\"a\":\"ANSWERMARKER\"}`
	for route, extra := range map[string]string{
		"/v1/chat/completions": `,"response_format":{"type":"json_object"}`,
		"/v1/responses":        `,"text":{"format":{"type":"json_object"}}`,
	} {
		h := newHarness(t)
		h.answers(http.StatusOK, "application/json", strings.Replace(messagesAnswer, answer, fenced, 1))
		got := h.post(route, bodyFor(route, "claude-opus", extra))
		if got.status != http.StatusOK || !strings.Contains(got.body, clean) || strings.Contains(got.body, "```") {
			t.Errorf("%s: %d %s", route, got.status, got.body)
		}
		if up := h.requests()[0]; !strings.Contains(up.body, "one valid JSON object") {
			t.Errorf("%s: provider got %s", route, up.body)
		}
		h.answers(http.StatusOK, "text/event-stream", strings.Replace(messagesStream, answer, fenced, 1))
		got = h.post(route, bodyFor(route, "claude-opus", extra+`,"stream":true`))
		if got.status != http.StatusOK || !strings.Contains(got.body, clean) || strings.Contains(got.body, "```") {
			t.Errorf("%s streamed: %d %s", route, got.status, got.body)
		}
		checkBilled(t, h.lastRecord())
	}
}

// The newest GPT models take function tools only through the Responses API.
func TestChatToolsReachModelsThatRefuseThem(t *testing.T) {
	t.Parallel()
	const (
		function = `,"tools":[{"type":"function","function":{"name":"f","parameters":{"type":"object"}}}]`
		custom   = `,"tools":[{"type":"custom","custom":{"name":"f"}}]`
	)
	for _, tt := range []struct {
		name, model, extra, path, kind, answer, sign string
	}{
		{"buffered", "gpt-6", function, "/v1/responses", "application/json", responsesAnswer, `"object":"chat.completion"`},
		{"streamed", "gpt-6", function + `,"stream":true`, "/v1/responses", "text/event-stream", responsesStream, "data: [DONE]"},
		{"without reasoning", "gpt-6-luna", function + `,"reasoning_effort":"none"`, "/v1/chat/completions", "application/json", chatAnswer, chatAnswer},
		{"other tools", "gpt-6", custom, "/v1/chat/completions", "application/json", chatAnswer, chatAnswer},
		{"no speaker of Responses", "local/gpt-6", function, "/v1/chat/completions", "application/json", chatAnswer, chatAnswer},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, tt.kind, tt.answer)
			model := tt.model
			if !strings.Contains(model, "/") {
				model = "openai/" + model
			}
			got := h.post("/v1/chat/completions", bodyFor("/v1/chat/completions", model, tt.extra))
			if got.status != http.StatusOK || !strings.Contains(got.body, answer) || !strings.Contains(got.body, tt.sign) {
				t.Fatalf("%d %s", got.status, got.body)
			}
			if up := h.requests()[0]; up.path != tt.path || !strings.Contains(up.body, `"tools"`) {
				t.Errorf("provider got %s %s", up.path, up.body)
			}
			rec := h.lastRecord()
			checkBilled(t, rec)
			if rec.Translated != (tt.path == "/v1/responses") {
				t.Errorf("translated = %v", rec.Translated)
			}
		})
	}
}

func TestAnthropicGetsAnOutputLimit(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", messagesAnswer)
	got := h.post("/v1/responses", bodyFor("/v1/responses", "claude-opus", `,"metadata":{"a":"b"}`))
	if body := h.requests()[0].body; !strings.Contains(body, `"max_tokens":5000`) {
		t.Errorf("limit from the price table is missing: %s", body)
	}
	if got.header.Get("X-Uprox-Dropped-Params") != "metadata" {
		t.Errorf("dropped params %q", got.header.Get("X-Uprox-Dropped-Params"))
	}
	delete(h.snap.Prices, "claude-")
	h.post("/v1/responses", bodyFor("/v1/responses", "claude-opus", ""))
	if body := h.requests()[1].body; !strings.Contains(body, `"max_tokens":8192`) {
		t.Errorf("fallback limit is missing: %s", body)
	}
}

func TestStreamPassthroughKeepsEveryByte(t *testing.T) {
	t.Parallel()
	tests := []struct{ name, route, model, extra, sent, want string }{
		{"messages", "/v1/messages", "claude-opus", "", messagesStream, messagesStream},
		{"responses", "/v1/responses", "gpt-6", "", responsesStream, responsesStream},
		{"chat asked for usage", "/v1/chat/completions", "gpt-6", `,"stream_options":{"include_usage":true}`, chatStream + chatUsageChunk + chatDone, chatStream + chatUsageChunk + chatDone},
		{"chat did not ask", "/v1/chat/completions", "gpt-6", `,"stream_options":{"x":1}`, chatStream + chatUsageChunk + chatDone, chatStream + chatDone},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "text/event-stream; charset=utf-8", tt.sent)
			got := h.post(tt.route, bodyFor(tt.route, tt.model, `,"stream":true`+tt.extra))
			if got.body != tt.want {
				t.Errorf("got  %q\nwant %q", got.body, tt.want)
			}
			if strings.Contains(tt.name, "chat") && !strings.Contains(h.requests()[0].body, `"include_usage":true`) {
				t.Error("usage was not requested")
			}
			checkBilled(t, h.lastRecord())
		})
	}
}

func TestStreamThatBreaksOffTellsTheClient(t *testing.T) {
	t.Parallel()
	tests := []struct{ route, model, part, want string }{
		{"/v1/messages", "claude-opus", before(messagesStream, "event: content_block_stop"), "event: error\ndata: {\"error\":{"},
		{"/v1/responses", "gpt-6", before(responsesStream, "event: response.completed"), `"type":"error"`},
		{"/v1/chat/completions", "gpt-6", chatStream, `data: {"error":{`},
		{"/v1/chat/completions", "claude-opus", before(messagesStream, "event: content_block_stop"), `"error"`},
	}
	for _, tt := range tests {
		t.Run(tt.route+" "+tt.model, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				_, _ = io.WriteString(w, tt.part)
				_ = http.NewResponseController(w).Flush()
				panic(http.ErrAbortHandler)
			})
			got := h.post(tt.route, bodyFor(tt.route, tt.model, `,"stream":true`))
			if !strings.Contains(got.body, answer) || !strings.Contains(got.body, tt.want) {
				t.Errorf("got %s", got.body)
			}
			if rec := h.lastRecord(); rec.Status != domain.StatusError || rec.StatusCode != http.StatusBadGateway {
				t.Errorf("record %+v", rec)
			}
		})
	}
}

func TestFallback(t *testing.T) {
	t.Parallel()
	failing := func(status int) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if strings.Contains(r.Header.Get("X-Test-Host"), "openai") {
				if status == 0 {
					panic(http.ErrAbortHandler)
				}
				w.WriteHeader(status)
				_, _ = io.WriteString(w, `{"error":{"message":"no"}}`)
				return
			}
			_, _ = io.WriteString(w, messagesAnswer)
		}
	}
	for status, want := range map[int]int{0: 200, 408: 200, 429: 200, 500: 200, 503: 200, 400: 400, 403: 403, 401: 200} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.token().Limits.DailyBudget = new(domain.Dollar * 1000)
			h.answersWith(failing(status))
			got := h.post("/v1/responses", bodyFor("/v1/responses", "smart", ""))
			if got.status != want {
				t.Fatalf("status %d: %s", got.status, got.body)
			}
			rec := h.lastRecord()
			if want == 200 {
				checkBilled(t, rec)
				if rec.Provider != domain.ProviderAnthropic || rec.RequestedModel != "smart" || !strings.Contains(rec.Detail, "failed over from openai") {
					t.Errorf("record %+v", rec)
				}
			}
			if len(h.recorder.records) != 1 {
				t.Errorf("%d records for one request", len(h.recorder.records))
			}
		})
	}
}

func TestFallbackRespectsLimits(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.AllowedModels = []string{"gpt-6"}
	h.answers(http.StatusServiceUnavailable, "application/json", `{}`)
	if got := h.post("/v1/responses", bodyFor("/v1/responses", "smart", "")); got.status != http.StatusServiceUnavailable {
		t.Errorf("status %d", got.status)
	}
	if n := len(h.requests()); n != 1 {
		t.Errorf("%d targets were tried, only one is allowed", n)
	}
}

func TestForeignReasoningIsRemovedOnPassthrough(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", messagesAnswer)
	// {"o":"responses","d":"secret"} wrapped by uprox for a Messages client
	blob := "uprox1.eyJvIjoicmVzcG9uc2VzIiwiZCI6InNlY3JldCJ9"
	got := h.post("/v1/messages", `{"model":"claude-opus","max_tokens":5000,"messages":[{"role":"user","content":"hi"},{"role":"assistant","content":[{"type":"thinking","thinking":"x","signature":"`+blob+`"},{"type":"text","text":"yes"}]},{"role":"user","content":"go"}]}`)
	if got.status != http.StatusOK || strings.Contains(h.requests()[0].body, "uprox1.") {
		t.Errorf("%d, provider got %s", got.status, h.requests()[0].body)
	}
}
