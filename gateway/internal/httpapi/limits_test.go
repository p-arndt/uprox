package httpapi_test

import (
	"bufio"
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestErrorFormats(t *testing.T) {
	t.Parallel()
	const nothing = "text/plain"
	routes := []struct{ name, path, body string }{
		{"openai", "/v1/responses", bodyFor("/v1/responses", "MODEL", "")},
		{"anthropic", "/v1/messages", bodyFor("/v1/messages", "MODEL", "")},
		{"gemini", "/v1beta/models/MODEL:generateContent", `{"contents":[]}`},
	}
	tests := []struct {
		name   string
		model  string
		status int
		setup  func(h *harness)
		want   [3]string // openai, anthropic, gemini
	}{
		{"unauthenticated", "gemini-pro", 401, func(h *harness) { delete(h.snap.TokensByHash, hashOf(clientToken)) },
			[3]string{`"type":"authentication_error"`, `"type":"authentication_error"`, `"status":"UNAUTHENTICATED"`}},
		{"expired", "gemini-pro", 401, func(h *harness) { h.token().ExpiresAt = new(time.Now().Add(-time.Second)) },
			[3]string{"expired", "expired", "expired"}},
		{"budget", "gemini-pro", 402, func(h *harness) { h.token().Limits.DailyBudget = new(domain.USD(0)) },
			[3]string{`"type":"insufficient_quota"`, `"type":"billing_error"`, `"status":"FAILED_PRECONDITION"`}},
		{"model denied", "gemini-pro", 403, func(h *harness) { h.snap.Teams["team"].Limits.AllowedModels = []string{"claude-*"} },
			[3]string{`Team \"Data\" does not allow model gemini-pro`, `"type":"permission_error"`, `"status":"PERMISSION_DENIED"`}},
		{"endpoint denied", "gemini-pro", 403, func(h *harness) { h.token().Endpoints = []domain.Endpoint{domain.EndpointImages} },
			[3]string{`Token \"ci\" does not allow the generate endpoint`, "generate endpoint", "generate endpoint"}},
		{"unknown model", "nonsense", 404, func(*harness) {},
			[3]string{`"code":"not_found"`, `"type":"not_found_error"`, `"status":"NOT_FOUND"`}},
		{"rate limited", "gemini-pro", 429, func(h *harness) {
			h.snap.Organization.RequestsPerMinute = new(5)
			h.limiter.decision.Allowed, h.limiter.decision.RetryAfter = false, 1500*time.Millisecond
		}, [3]string{`Rate limit of the organization`, `"type":"rate_limit_error"`, `"status":"RESOURCE_EXHAUSTED"`}},
	}
	for _, tt := range tests {
		for i, route := range routes {
			t.Run(tt.name+" "+route.name, func(t *testing.T) {
				t.Parallel()
				h := newHarness(t)
				h.answers(http.StatusOK, nothing, "must not be called")
				tt.setup(h)
				got := h.post(strings.Replace(route.path, "MODEL", tt.model, 1), strings.Replace(route.body, "MODEL", tt.model, 1))
				if got.status != tt.status || !strings.Contains(got.body, tt.want[i]) {
					t.Errorf("%d %s", got.status, got.body)
				}
				if tt.status == 429 && got.header.Get("Retry-After") != "2" {
					t.Errorf("Retry-After %q", got.header.Get("Retry-After"))
				}
				if len(h.requests()) != 0 {
					t.Error("the provider was called")
				}
				if tt.status != 401 && tt.status != 404 {
					if rec := h.lastRecord(); rec.Status != domain.StatusDenied || rec.StatusCode != tt.status || rec.Detail == "" {
						t.Errorf("record %+v", rec)
					}
				}
			})
		}
	}
}

func TestBudgetOfEveryLevel(t *testing.T) {
	t.Parallel()
	budget := new(5 * domain.Dollar / 100)
	tests := []struct {
		name            string
		set             func(h *harness)
		message, detail string
	}{
		{"organization", func(h *harness) { h.snap.Organization.MonthlyBudget = budget },
			"Monthly budget of the organization is used up", "Monthly budget of the organization is used up"},
		{"team", func(h *harness) { h.snap.Teams["team"].Limits.DailyBudget = budget },
			`Daily budget of team \"Data\" is used up`, `Daily budget of team "Data" is used up`},
		{"project", func(h *harness) { h.snap.Projects["project"].Limits.MonthlyBudget = budget },
			`Monthly budget of project \"Billing bot\" is used up ($0.05)`, `Monthly budget of project "Billing bot" is used up ($0.05)`},
		{"token", func(h *harness) { h.token().Limits.DailyBudget = budget },
			`Daily budget of token \"ci\" is used up ($0.05)`, `Daily budget of token "ci" is used up ($0.05)`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			tt.set(h)
			h.answers(http.StatusOK, "application/json", responsesAnswer)
			body := bodyFor("/v1/responses", "gpt-6", "")
			// each answer costs 2 cents, so the third one crosses 5 cents
			for i := range 3 {
				if got := h.post("/v1/responses", body); got.status != http.StatusOK {
					t.Fatalf("request %d: %d %s", i, got.status, got.body)
				}
			}
			got := h.post("/v1/responses", body)
			if got.status != http.StatusPaymentRequired || !strings.Contains(got.body, tt.message+`"`) {
				t.Errorf("%d %s", got.status, got.body)
			}
			if rec := h.lastRecord(); rec.Detail != tt.detail {
				t.Errorf("detail %q", rec.Detail)
			}
		})
	}
}

func TestReservationsHoldBackParallelRequests(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.DailyBudget = new(domain.Dollar)
	release := make(chan struct{})
	var arrived atomic.Int32
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		arrived.Add(1)
		<-release
		_, _ = io.WriteString(w, responsesAnswer)
	})
	// an output limit of 5000 tokens reserves $10
	body := bodyFor("/v1/responses", "gpt-6", `,"max_output_tokens":5000`)
	var denied atomic.Int32
	var wg sync.WaitGroup
	for range 10 {
		wg.Go(func() {
			if got := h.post("/v1/responses", body); got.status == http.StatusPaymentRequired {
				if denied.Add(1) == 9 {
					close(release)
				}
			}
		})
	}
	wg.Wait()
	if arrived.Load() != 1 || denied.Load() != 9 {
		t.Errorf("%d reached the provider, %d were refused", arrived.Load(), denied.Load())
	}
}

func TestFailingInfrastructure(t *testing.T) {
	t.Parallel()
	body := bodyFor("/v1/responses", "gpt-6", "")
	tests := []struct {
		name  string
		setup func(h *harness)
		want  int
	}{
		{"log queue full with budget", func(h *harness) { h.recorder.full.Store(true); h.token().Limits.DailyBudget = new(domain.Dollar) }, 503},
		{"log queue full without budget", func(h *harness) { h.recorder.full.Store(true) }, 200},
		{"spend unreadable with budget", func(h *harness) { h.spend.err = errors.New("down"); h.token().Limits.DailyBudget = new(domain.Dollar) }, 503},
		{"spend unreadable without budget", func(h *harness) { h.spend.err = errors.New("down") }, 200},
		{"rate limiter down", func(h *harness) { h.limiter.err = errors.New("down"); h.token().Limits.RequestsPerMinute = new(1) }, 200},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", responsesAnswer)
			tt.setup(h)
			if got := h.post("/v1/responses", body); got.status != tt.want {
				t.Errorf("%d %s", got.status, got.body)
			}
		})
	}
}

// disconnect reads the first line of an answer and then goes away.
func disconnect(t *testing.T, h *harness, path, body string, readFirst bool) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, h.url+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+clientToken)
	if !readFirst {
		time.AfterFunc(50*time.Millisecond, cancel)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	_, _ = bufio.NewReader(resp.Body).ReadString('\n')
}

func waitForRecord(t *testing.T, h *harness) domain.RequestRecord {
	t.Helper()
	for range 500 {
		h.recorder.mu.Lock()
		n := len(h.recorder.records)
		h.recorder.mu.Unlock()
		if n > 0 {
			return h.lastRecord()
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("the request was never recorded")
	return domain.RequestRecord{}
}

func TestDisconnect(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, route, model, part string
		readFirst, budgeted      bool
		wantCost                 bool
	}{
		{"before usage with budget", "/v1/chat/completions", "gpt-6", chatStream, true, true, true},
		{"before usage without budget", "/v1/chat/completions", "gpt-6", chatStream, true, false, true},
		{"partial usage", "/v1/messages", "claude-opus", before(messagesStream, "event: content_block_stop"), true, true, true},
		{"translated", "/v1/responses", "claude-opus", before(messagesStream, "event: content_block_stop"), true, true, true},
		{"before the first byte", "/v1/responses", "gpt-6", "", false, true, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			if tt.budgeted {
				h.token().Limits.DailyBudget = new(100 * domain.Dollar)
			}
			gone := make(chan struct{})
			h.answersWith(func(w http.ResponseWriter, r *http.Request) {
				if tt.part != "" {
					w.Header().Set("Content-Type", "text/event-stream")
					_, _ = io.WriteString(w, tt.part)
					_ = http.NewResponseController(w).Flush()
				}
				<-r.Context().Done()
				close(gone)
			})
			disconnect(t, h, tt.route, bodyFor(tt.route, tt.model, `,"stream":true`), tt.readFirst)
			select {
			case <-gone:
			case <-time.After(5 * time.Second):
				t.Fatal("the provider call was not cancelled")
			}
			rec := waitForRecord(t, h)
			if rec.Status != domain.StatusError || rec.StatusCode != 499 {
				t.Errorf("record %+v", rec)
			}
			if tt.wantCost && !strings.Contains(rec.Detail, "estimated") {
				t.Errorf("detail %q", rec.Detail)
			}
			if (rec.Cost != nil && *rec.Cost > 0) != tt.wantCost {
				t.Errorf("cost %v, detail %q", rec.Cost, rec.Detail)
			}
		})
	}
}

func TestCache(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.snap.Organization.CacheTTL = new(time.Hour)
	h.answers(http.StatusOK, "application/json", responsesAnswer)
	ask := func(token, body string) string {
		t.Helper()
		got := h.do(http.MethodPost, "/v1/responses", body, map[string]string{"Authorization": "Bearer " + token})
		if got.status != http.StatusOK || got.body != responsesAnswer {
			t.Fatalf("%d %s", got.status, got.body)
		}
		if err := h.service.Wait(t.Context()); err != nil {
			t.Fatal(err)
		}
		return got.header.Get("X-Uprox-Cache")
	}
	fixed := `{"model":"gpt-6","input":"PROMPTMARKER","temperature":0,"user":"a"}`
	if got := ask(clientToken, fixed); got != "MISS" {
		t.Errorf("first request: %q", got)
	}
	if got := ask(clientToken, `{"user":"b", "temperature":0.0,"input":"PROMPTMARKER","model":"gpt-6"}`); got != "MISS" {
		t.Errorf("0 and 0.0 are different JSON, got %q", got)
	}
	if got := ask(clientToken, `{"user":"b","temperature":0,  "input":"PROMPTMARKER","model":"openai/gpt-6"}`); got != "HIT" {
		t.Errorf("same request in another order: %q", got)
	}
	rec := h.lastRecord()
	if rec.Cost == nil || *rec.Cost != 0 || rec.Saved == nil || *rec.Saved != answerCost || *rec.SavedInput != 10 || *rec.SavedOutput != 5 {
		t.Errorf("hit recorded as %+v", rec)
	}
	if got := ask(otherToken, fixed); got != "MISS" {
		t.Errorf("another project read the answer: %q", got)
	}
	for _, body := range []string{
		`{"model":"gpt-6","input":"PROMPTMARKER"}`,
		`{"model":"gpt-6","input":"PROMPTMARKER","temperature":1}`,
		`{"model":"gpt-6","input":"PROMPTMARKER","temperature":0,"previous_response_id":"r"}`,
	} {
		if got := ask(clientToken, body); got != "" {
			t.Errorf("%s was cached: %q", body, got)
		}
	}
}

func TestStreamsAreCachedOnlyWhenComplete(t *testing.T) {
	t.Parallel()
	for _, complete := range []bool{true, false} {
		h := newHarness(t)
		h.snap.Organization.CacheTTL = new(time.Hour)
		body := chatStream
		if complete {
			body += chatUsageChunk + chatDone
		}
		h.answers(http.StatusOK, "text/event-stream", body)
		request := bodyFor("/v1/chat/completions", "gpt-6", `,"stream":true,"seed":1`)
		first := h.post("/v1/chat/completions", request)
		if err := h.service.Wait(t.Context()); err != nil {
			t.Fatal(err)
		}
		second := h.post("/v1/chat/completions", request)
		if hit := second.header.Get("X-Uprox-Cache") == "HIT"; hit != complete || first.body != second.body {
			t.Errorf("complete=%v: hit=%v", complete, hit)
		}
	}
}

func TestProviderErrors(t *testing.T) {
	t.Parallel()
	const native = `{"error" : {"message":"too long: PROMPTMARKER","type":"x","extra":1}}`
	tests := []struct {
		name, route, model string
		status             int
		contentType, sent  string
		wantStatus         int
		want               string
	}{
		{"same format is untouched", "/v1/responses", "gpt-6", 422, "application/json", native, 422, native},
		{"translated", "/v1/messages", "gpt-6", 422, "application/json", native, 422, `"error":{"message":"too long: PROMPTMARKER","type":"invalid_request_error"}`},
		{"gemini list", "/v1/responses", "gemini-pro", 400, "application/json", `[{"error":{"code":400,"message":"bad"}}]`, 400, `"message":"bad"`},
		{"html", "/v1/responses", "gpt-6", 520, "text/html", "<h1>x</h1>", 520, `"message":"The provider answered with status 520"`},
		{"rejected key", "/v1/responses", "gpt-6", 401, "application/json", `{"error":{"message":"Incorrect API key PROVIDERKEY"}}`, 502, "rejected the gateway's credentials"},
		{"redirect", "/v1/responses", "gpt-6", 302, "text/html", "", 502, "unexpected answer"},
		{"not an answer", "/v1/messages", "gpt-6", 200, "application/json", `<html>`, 502, "could not be translated"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", tt.contentType)
				w.Header().Set("Retry-After", "7")
				w.WriteHeader(tt.status)
				_, _ = io.WriteString(w, tt.sent)
			})
			got := h.post(tt.route, bodyFor(tt.route, tt.model, ""))
			if got.status != tt.wantStatus || !strings.Contains(got.body, tt.want) || strings.Contains(got.body, providerKey) {
				t.Errorf("%d %s", got.status, got.body)
			}
			if tt.status == tt.wantStatus && got.header.Get("Retry-After") != "7" {
				t.Error("Retry-After was lost")
			}
			if rec := h.lastRecord(); rec.Status != domain.StatusError || rec.StatusCode != tt.wantStatus {
				t.Errorf("record %+v", rec)
			}
		})
	}
}

func TestRequestsThatAreRefusedEarly(t *testing.T) {
	t.Parallel()
	valid := bodyFor("/v1/responses", "gpt-6", "")
	tests := []struct {
		name, method, path, body string
		header                   map[string]string
		status                   int
		want                     string
	}{
		{"token in the query", "POST", "/v1/responses?key=" + clientToken, valid, map[string]string{"Authorization": ""}, 401, "Missing or invalid"},
		{"second model", "POST", "/v1/responses", `{"model":"gpt-6","model":"gpt-6-mini"}`, nil, 400, "twice"},
		{"no model", "POST", "/v1/responses", `{"input":"x"}`, nil, 400, `"param":"model"`},
		{"not json", "POST", "/v1/responses", `PROMPTMARKER`, nil, 400, "JSON object"},
		{"background", "POST", "/v1/responses", `{"model":"gpt-6","background":true}`, nil, 400, `"param":"background"`},
		{"too large", "POST", "/v1/responses", strings.Repeat(" ", 600<<10), nil, 413, "larger than"},
		{"compressed", "POST", "/v1/responses", valid, map[string]string{"Content-Encoding": "gzip"}, 400, "Compressed"},
		{"count tokens elsewhere", "POST", "/v1/messages/count_tokens", bodyFor("/v1/messages", "gpt-6", ""), nil, 400, "Anthropic"},
		{"unknown route", "GET", "/v1/nothing", "", nil, 404, "Unknown route"},
		{"unknown gemini route", "GET", "/v1beta/files", "", nil, 404, `"status":"NOT_FOUND"`},
		{"wrong method", "GET", "/v1/responses", "", nil, 404, "Unknown route"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", "{}")
			got := h.do(tt.method, tt.path, tt.body, tt.header)
			if got.status != tt.status || !strings.Contains(got.body, tt.want) || !strings.HasPrefix(got.header.Get("Content-Type"), "application/json") {
				t.Errorf("%d %s", got.status, got.body)
			}
			if len(h.requests()) != 0 {
				t.Error("the provider was called")
			}
		})
	}
}
