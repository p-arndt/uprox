package httpapi_test

import (
	"bufio"
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestUnpricedModelsWithBudget(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.snap.Teams["team"].Limits.MonthlyBudget = new(domain.Dollar)
	h.answers(http.StatusOK, "application/json", chatAnswer)
	const want = `llama has no price, so the monthly budget of team \"Data\" cannot be enforced. An administrator can set a price under Models.`
	body := bodyFor("/v1/chat/completions", "llama", "")
	if got := h.post("/v1/chat/completions", body); got.status != http.StatusPaymentRequired || !strings.Contains(got.body, want) {
		t.Errorf("%d %s", got.status, got.body)
	}
	if got := h.post("/v1/realtime/client_secrets", `{"session":{"model":"openai/gpt-rt"}}`); got.status != http.StatusPaymentRequired {
		t.Errorf("realtime: %d %s", got.status, got.body)
	}
	if len(h.requests()) != 0 {
		t.Error("the provider was called")
	}
	h.snap.Connections[3].Provider = domain.ProviderOllama
	if got := h.post("/v1/chat/completions", body); got.status != http.StatusOK {
		t.Errorf("ollama: %d %s", got.status, got.body)
	}
}

func TestImplausibleUsageIsCapped(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", strings.Replace(responsesAnswer, `"input_tokens":10,"output_tokens":5`, `"input_tokens":1e15,"output_tokens":1e15`, 1))
	h.post("/v1/responses", bodyFor("/v1/responses", "gpt-6", ""))
	// 10M input at $1000 and 1M output at $2000 per million
	if rec := h.lastRecord(); *rec.Cost != 12_000*domain.Dollar || !strings.Contains(h.logs.String(), "implausible usage") {
		t.Errorf("cost %v", *rec.Cost)
	}
}

func TestBrokenAnswerIsChargedOnce(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Content-Length", "5000")
		_, _ = io.WriteString(w, responsesAnswer[:200])
		_ = http.NewResponseController(w).Flush()
		panic(http.ErrAbortHandler)
	})
	got := h.post("/v1/responses", bodyFor("/v1/responses", "smart", ""))
	rec := h.lastRecord()
	if got.status != http.StatusBadGateway || len(h.requests()) != 1 || rec.Cost == nil || *rec.Cost <= 0 || !strings.Contains(rec.Detail, "estimated") {
		t.Errorf("%d after %d calls, record %+v", got.status, len(h.requests()), rec)
	}
}

func TestInterruptedImageStreamCostsTheReservation(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "text/event-stream", "data: {\"type\":\"image_generation.partial_image\",\"b64_json\":\"AAAA\"}\n\n")
	h.post("/v1/images/generations", `{"model":"gpt-6","prompt":"x","stream":true}`)
	// at least 4096 output tokens at $2000 per million
	if rec := h.lastRecord(); rec.Status != domain.StatusError || rec.Cost == nil || *rec.Cost < 8*domain.Dollar {
		t.Errorf("record %+v", rec)
	}
}

func TestImplicitLimitReservesModestly(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.snap.Prices["claude-"] = domain.Price{Input: 4, Output: 20, MaxOutputTokens: 128_000}
	h.token().Limits.DailyBudget = new(2 * domain.Dollar)
	arrived, release := make(chan struct{}, 2), make(chan struct{})
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		arrived <- struct{}{}
		<-release
		_, _ = io.WriteString(w, messagesAnswer)
	})
	done := make(chan int, 2)
	for range 2 {
		go func() { done <- h.post("/v1/responses", bodyFor("/v1/responses", "claude-opus", "")).status }()
		select {
		case <-arrived:
		case status := <-done:
			t.Errorf("refused with %d although nothing is spent", status)
		}
	}
	close(release)
	for range 2 - len(done) {
		<-done
	}
}

func TestClientLeavesAfterTheFinalEvent(t *testing.T) {
	t.Parallel()
	for route, model := range map[string]string{"/v1/chat/completions": "gpt-6", "/v1/messages": "llama"} {
		t.Run(route, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.snap.Organization.CacheTTL = new(time.Hour)
			h.answersWith(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				_, _ = io.WriteString(w, chatStream+chatUsageChunk+chatDone)
				_ = http.NewResponseController(w).Flush()
				<-r.Context().Done()
			})
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			body := bodyFor(route, model, `,"stream":true,"temperature":0`)
			req, _ := http.NewRequestWithContext(ctx, http.MethodPost, h.url+route, strings.NewReader(body))
			req.Header.Set("Authorization", "Bearer "+clientToken)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			defer resp.Body.Close()
			lines := bufio.NewScanner(resp.Body)
			for lines.Scan() {
				if text := lines.Text(); strings.Contains(text, "[DONE]") || strings.Contains(text, `"message_stop"`) {
					break
				}
			}
			cancel()
			if rec := waitForRecord(t, h); rec.Status != domain.StatusOK {
				t.Errorf("a complete answer was recorded as %+v", rec)
			}
			for range 100 {
				h.cache.mu.Lock()
				n := len(h.cache.entries)
				h.cache.mu.Unlock()
				if n == 1 {
					return
				}
				time.Sleep(10 * time.Millisecond)
			}
			t.Error("a complete answer was not cached")
		})
	}
}

func TestStreamWithoutFinalEventIsAnError(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "text/event-stream", before(messagesStream, "event: message_delta"))
	got := h.post("/v1/messages", bodyFor("/v1/messages", "claude-opus", `,"stream":true`))
	if rec := h.lastRecord(); rec.Status != domain.StatusError || !strings.Contains(got.body, "event: error") {
		t.Errorf("record %+v, client got %s", rec, got.body)
	}
}

func TestSilentProviderDoesNotSilenceTheGateway(t *testing.T) {
	t.Parallel()
	for route, ping := range map[string]string{"/v1/messages": "event: ping", "/v1/chat/completions": ": keep-alive"} {
		t.Run(route, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			model, stream := "gpt-6", responsesStream
			if route != "/v1/messages" {
				model, stream = "claude-opus", messagesStream
			}
			h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				_ = http.NewResponseController(w).Flush()
				time.Sleep(200 * time.Millisecond)
				_, _ = io.WriteString(w, stream)
			})
			got := h.post(route, bodyFor(route, model, `,"stream":true`))
			if !strings.HasPrefix(got.body, ping) || !strings.Contains(got.body, answer) {
				t.Errorf("got %s", got.body)
			}
			checkBilled(t, h.lastRecord())
		})
	}
}

func TestStopSequencesAtAResponsesUpstream(t *testing.T) {
	t.Parallel()
	for _, stream := range []bool{false, true} {
		h := newHarness(t)
		extra := `,"stop_sequences":["MARKER"]`
		h.answers(http.StatusOK, "application/json", responsesAnswer)
		if stream {
			extra += `,"stream":true`
			h.answers(http.StatusOK, "text/event-stream", responsesStream)
		}
		got := h.post("/v1/messages", bodyFor("/v1/messages", "gpt-6", extra))
		if got.status != http.StatusOK || strings.Contains(got.body, answer) || !strings.Contains(got.body, "ANSWER") ||
			!strings.Contains(got.body, `"stop_sequence":"MARKER"`) {
			t.Errorf("stream=%v: %d %s", stream, got.status, got.body)
		}
		checkBilled(t, h.lastRecord())
	}
}

func TestRetryAdviceReachesTheClient(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Should-Retry", "false")
		w.WriteHeader(http.StatusTooManyRequests)
	})
	if got := h.post("/v1/messages", bodyFor("/v1/messages", "claude-opus", "")); got.header.Get("X-Should-Retry") != "false" {
		t.Errorf("headers %v", got.header)
	}
}
