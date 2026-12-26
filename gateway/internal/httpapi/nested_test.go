package httpapi_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestNestedModelsObeyTheLimits(t *testing.T) {
	t.Parallel()
	only := func(models ...string) func(*harness) {
		return func(h *harness) { h.token().Limits.AllowedModels = models }
	}
	noImages := func(h *harness) { h.token().Endpoints = []domain.Endpoint{domain.EndpointGenerate} }
	budget := func(h *harness) { h.token().Limits.DailyBudget = new(100 * domain.Dollar) }
	tests := []struct {
		name, route, model, extra string
		setup                     func(*harness)
		want                      int
	}{
		{"image model", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation","model":"gpt-image"}]`, only("gpt-6"), 403},
		{"image model spelled differently", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation","Model":"gpt-image"}]`, only("gpt-6"), 400},
		{"svg author", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation","model":"gpt-6","svg":{"model":"gpt-9"}}]`, only("gpt-6"), 403},
		{"image default", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation"}]`, only("gpt-6"), 400},
		{"image default without limits", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation"}]`, func(*harness) {}, 200},
		{"image endpoint", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation","model":"gpt-image"}]`, noImages, 403},
		{"allowed", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation","model":"gpt-image"}]`, only("gpt-*"), 200},
		{"tool found later", "/v1/responses", "gpt-6", `,"tools":[],"moderation":{"model":"other"}`, only("gpt-6"), 403},
		{"parameter of a function", "/v1/responses", "gpt-6", `,"tools":[{"type":"function","name":"f","parameters":{"default":{"model":"x"}}}]`, only("gpt-6"), 200},
		{"advisor", "/v1/messages", "claude-opus", `,"tools":[{"type":"advisor_20260301","name":"advisor","model":"claude-big"}]`, only("claude-opus"), 403},
		{"fallback", "/v1/messages", "claude-opus", `,"fallbacks":[{"model":"claude-big"}]`, only("claude-opus"), 403},
		{"default fallback", "/v1/messages", "claude-opus", `,"fallbacks":"default"`, only("claude-opus"), 400},
		{"default fallback with a budget", "/v1/messages", "claude-opus", `,"fallbacks":"default"`, budget, 200},
		{"image default with a budget", "/v1/responses", "gpt-6", `,"tools":[{"type":"image_generation"}]`, budget, 400},
		{"MCP tool named model", "/v1/messages", "claude-opus", `,"tools":[{"type":"mcp_toolset","mcp_server_name":"m","configs":{"model":{"enabled":true}}}]`, budget, 200},
		{"model list", "/v1/chat/completions", "llama", `,"models":["llama","big"]`, only("llama"), 403},
		{"not a name", "/v1/chat/completions", "llama", `,"models":[{"model":"big"}]`, func(*harness) {}, 400},
		{"advisor without a price", "/v1/messages", "claude-opus", `,"tools":[{"type":"advisor_20260301","name":"advisor","model":"big"}]`, budget, 402},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			tt.setup(h)
			h.answers(http.StatusOK, "application/json", responsesAnswer)
			got := h.post(tt.route, bodyFor(tt.route, tt.model, tt.extra))
			if got.status != tt.want || (len(h.requests()) > 0) != (tt.want == 200) {
				t.Errorf("%d %s, provider calls %d", got.status, got.body, len(h.requests()))
			}
		})
	}
}

func TestToolsInsideTheConversation(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.AllowedModels = []string{"gpt-6", "claude-opus"}
	h.answers(http.StatusOK, "application/json", responsesAnswer)
	for route, body := range map[string]string{
		"/v1/responses": `{"model":"gpt-6","input":[{"type":"additional_tools","tools":[{"type":"image_generation","model":"gpt-image"}]}]}`,
		"/v1/messages":  `{"model":"claude-opus","max_tokens":5,"messages":[{"role":"system","content":[{"type":"tool_addition","tool":{"type":"advisor_20260301","model":"claude-big"}}]}]}`,
	} {
		if got := h.post(route, body); got.status != http.StatusForbidden {
			t.Errorf("%s: %d %s", route, got.status, got.body)
		}
	}
}

func TestKeysThatDifferOnlyInCase(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	for _, key := range []string{"Model", "STREAM", "Stream_options", "Tools", "Fallbacks", "MODELS"} {
		if got := h.post("/v1/chat/completions", bodyFor("", "llama", `,"`+key+`":"x"`)); got.status != http.StatusBadRequest {
			t.Errorf("%s: %d %s", key, got.status, got.body)
		}
	}
	if len(h.requests()) != 0 {
		t.Error("the provider was called")
	}
}

func TestIterationsAreBilledAtTheirOwnPrice(t *testing.T) {
	t.Parallel()
	const usage = `"usage":{"input_tokens":10,"output_tokens":5,"iterations":[
		{"type":"message","input_tokens":10,"output_tokens":5},
		{"type":"advisor_message","model":"claude-big","input_tokens":100,"output_tokens":10}]}`
	h := newHarness(t)
	h.snap.Prices["claude-big"] = domain.Price{Input: 10_000, Output: 20_000}
	h.answers(http.StatusOK, "application/json", strings.Replace(messagesAnswer, `"usage":{"input_tokens":10,"output_tokens":5}`, usage, 1))
	body := bodyFor("/v1/messages", "claude-opus", `,"tools":[{"type":"advisor_20260301","model":"claude-big"}]`)
	h.post("/v1/messages", body)
	want := answerCost + 1200*domain.Dollar/1000
	if rec := h.lastRecord(); rec.Cost == nil || *rec.Cost != want || *rec.Usage.Input != 110 {
		t.Errorf("cost %v, usage %+v, want %v", rec.Cost, rec.Usage, want)
	}
	stream := strings.Replace(messagesStream, `"usage":{"output_tokens":5}`, strings.ReplaceAll(usage, "\n", ""), 1)
	h.answers(http.StatusOK, "text/event-stream", stream)
	h.post("/v1/messages", strings.Replace(body, `"max_tokens"`, `"stream":true,"max_tokens"`, 1))
	if rec := h.lastRecord(); rec.Cost == nil || *rec.Cost != want {
		t.Errorf("streamed: cost %v, want %v", rec.Cost, want)
	}
}

func TestTheLogNamesTheFieldButNotItsContent(t *testing.T) {
	t.Parallel()
	for extra, want := range map[string]string{
		`,"fallbacks":"default"`:                           "invalid request: fallbacks",
		`,"` + prompt + ` text":1,"` + prompt + ` text":2`: "invalid request",
	} {
		h := newHarness(t)
		h.token().Limits.AllowedModels = []string{"claude-opus"}
		h.post("/v1/messages", bodyFor("/v1/messages", "claude-opus", extra))
		if got := h.lastRecord().Detail; got != want {
			t.Errorf("%s: detail %q, want %q", extra, got, want)
		}
	}
}

func TestDefaultFallbackIsBilledAtItsOwnPrice(t *testing.T) {
	t.Parallel()
	const usage = `"usage":{"input_tokens":100,"output_tokens":10,"iterations":[
		{"type":"message","model":"claude-opus","input_tokens":10,"output_tokens":5},
		{"type":"fallback_message","model":"claude-big","input_tokens":100,"output_tokens":10}]}`
	h := newHarness(t)
	h.snap.Prices["claude-big"] = domain.Price{Input: 10_000, Output: 20_000}
	h.token().Limits.DailyBudget = new(100 * domain.Dollar)
	h.answers(http.StatusOK, "application/json", strings.Replace(messagesAnswer, `"usage":{"input_tokens":10,"output_tokens":5}`, usage, 1))
	h.post("/v1/messages", bodyFor("/v1/messages", "claude-opus", `,"fallbacks":"default"`))
	want := answerCost + 1200*domain.Dollar/1000
	if rec := h.lastRecord(); rec.Cost == nil || *rec.Cost != want {
		t.Errorf("cost %v, want %v", rec.Cost, want)
	}
}

func TestPremiumRates(t *testing.T) {
	t.Parallel()
	tests := []struct{ route, model, extra, field string }{
		{"/v1/messages", "claude-opus", `,"speed":"fast"`, "speed"},
		{"/v1/messages", "claude-opus", `,"inference_geo":"us"`, "inference_geo"},
		{"/v1/messages", "claude-opus", `,"fallbacks":[{"model":"claude-x","speed":"fast"}]`, "fallbacks[0].speed"},
		{"/v1/responses", "gpt-6", `,"service_tier":"priority"`, "service_tier"},
		{"/v1/chat/completions", "gpt-6", `,"service_tier":"fast"`, "service_tier"},
		{"/v1/responses", "gpt-6", `,"service_tier":"flex"`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.extra, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", responsesAnswer)
			body := bodyFor(tt.route, tt.model, tt.extra)
			if got := h.post(tt.route, body); got.status != http.StatusOK || !strings.Contains(h.lastRecord().Detail, tt.field) {
				t.Errorf("without a budget: %d, detail %q", got.status, h.lastRecord().Detail)
			}
			h.token().Limits.DailyBudget = new(100 * domain.Dollar)
			want := http.StatusPaymentRequired
			if tt.field == "" {
				want = http.StatusOK
			}
			if got := h.post(tt.route, body); got.status != want || !strings.Contains(got.body, tt.field) {
				t.Errorf("with a budget: %d %s", got.status, got.body)
			}
		})
	}
}

func TestForeignReasoningLeavesTheRestAlone(t *testing.T) {
	t.Parallel()
	const foreign = "uprox1.eyJvIjoicmVzcG9uc2VzIiwiZCI6InNlY3JldCJ9" // origin responses
	const own = "uprox1.eyJvIjoibWVzc2FnZXMiLCJkIjoic2lnIn0"          // origin messages, data "sig"
	tests := map[string]struct{ route, sent, want string }{
		"thinking": {"/v1/messages",
			`{"model":"claude-opus", "top_k":5,"max_tokens":9,"messages":[ {"role":"assistant","content":[{"type":"thinking","thinking":"x","signature":"` + foreign + `"}, {"type":"text","text":"y","cache_control":{"type":"ephemeral"}}]} ]}`,
			`{"model":"claude-opus", "top_k":5,"max_tokens":9,"messages":[ {"role":"assistant","content":[{"type":"text","text":"y","cache_control":{"type":"ephemeral"}}]} ]}`},
		"message of nothing else": {"/v1/messages",
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"user","content":"a"},{"role":"assistant","content":[{"type":"redacted_thinking","data":"` + foreign + `"}]}]}`,
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"user","content":"a"}]}`},
		"own state": {"/v1/messages",
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"assistant","content":[{"type":"thinking","thinking":"x","signature":"` + own + `"}]}]}`,
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"assistant","content":[{"type":"thinking","thinking":"x","signature":"sig"}]}]}`},
		"quoted": {"/v1/messages",
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"user","content":[{"type":"text","text":"uprox1.","cache_control":{}}]}]}`,
			`{"model":"claude-opus","max_tokens":9,"messages":[{"role":"user","content":[{"type":"text","text":"uprox1.","cache_control":{}}]}]}`},
		"responses": {"/v1/responses",
			`{"model":"gpt-6","input":[{"type":"reasoning","encrypted_content":"` + own + `"},{"role":"user","content":"a"}],"x":1}`,
			`{"model":"gpt-6","input":[{"role":"user","content":"a"}],"x":1}`},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", messagesAnswer)
			got := h.post(tt.route, tt.sent)
			if got.status != http.StatusOK {
				t.Fatalf("%d %s", got.status, got.body)
			}
			if body := h.requests()[0].body; body != tt.want {
				t.Errorf("got  %s\nwant %s", body, tt.want)
			}
		})
	}
}
