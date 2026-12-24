package httpapi_test

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

func TestFormPartsMustBeUnambiguous(t *testing.T) {
	t.Parallel()
	for name, header := range map[string]string{
		"attachment":       `Content-Disposition: attachment; name=model`,
		"trailing garbage": `Content-Disposition: form-data; name="model"; x`,
		"other case":       `Content-Disposition: form-data; name="Model"`,
		"list":             `Content-Disposition: form-data; name="model[]"`,
		"encoded":          "Content-Disposition: form-data; name=\"x\"\r\nContent-Transfer-Encoding: base64",
		"none":             `Content-Type: text/plain`,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "text/plain", "x")
			body := "--b\r\n" + header + "\r\n\r\nother\r\n--b\r\nContent-Disposition: form-data; name=model\r\n\r\nopenai/whisper\r\n--b--\r\n"
			got := h.do(http.MethodPost, "/v1/audio/transcriptions", body, map[string]string{"Content-Type": "multipart/form-data; boundary=b"})
			if got.status != http.StatusBadRequest || len(h.requests()) != 0 {
				t.Errorf("%d %s", got.status, got.body)
			}
		})
	}
}

func TestRealtimeBodiesMustBeUnambiguous(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	for _, session := range []string{
		`{"model":"openai/gpt-rt","model":"openai/other"}`, `{"Model":"openai/gpt-rt"}`, `{"model":5}`,
		`{"model":"openai/gpt-rt","audio":{"input":{"transcription":{"model":"a","model":"b"}}}}`,
	} {
		if got := h.post("/v1/realtime/client_secrets", `{"session":`+session+`}`); got.status != http.StatusBadRequest {
			t.Errorf("%s: %d %s", session, got.status, got.body)
		}
	}
}

func TestRateLimitComesBeforeTheBody(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.RequestsPerMinute = new(1)
	h.limiter.decision.Allowed = false
	if got := h.post("/v1/responses", "not json"); got.status != http.StatusTooManyRequests {
		t.Errorf("%d %s", got.status, got.body)
	}
	h.limiter.decision.Allowed = true
	h.token().Endpoints = []domain.Endpoint{domain.EndpointImages}
	if got := h.post("/v1beta/models/gemini-pro:embedContent", "not json"); got.status != http.StatusForbidden || h.lastRecord().Endpoint != domain.EndpointEmbeddings {
		t.Errorf("%d %s", got.status, got.body)
	}
	h.token().Endpoints = nil
	h.post("/v1/responses", "not json")
	if n := h.limiter.calls.Load(); n != 3 {
		t.Errorf("%d of 3 refused requests were counted", n)
	}
}

// slowClient sends a request head and then parts of the body with pauses.
func slowClient(t *testing.T, h *harness, token string, size int, parts ...string) (status string, took time.Duration) {
	t.Helper()
	conn, err := net.Dial("tcp", strings.TrimPrefix(h.url, "http://"))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	started := time.Now()
	_ = conn.SetDeadline(started.Add(15 * time.Second))
	_, _ = fmt.Fprintf(conn, "POST /v1/responses HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer %s\r\nContent-Length: %d\r\n\r\n", token, size)
	for _, p := range parts {
		_, _ = io.WriteString(conn, p)
		time.Sleep(200 * time.Millisecond)
	}
	out, err := io.ReadAll(conn)
	if err != nil {
		t.Errorf("the connection was not closed: %v", err)
	}
	status, _, _ = strings.Cut(string(out), "\r\n")
	return status, time.Since(started)
}

func TestStalledBodies(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", responsesAnswer)
	if status, _ := slowClient(t, h, clientToken, 1000, "{"); !strings.Contains(status, "400") {
		t.Errorf("a stalled body: %q", status)
	}
	// single bytes are no progress
	if status, _ := slowClient(t, h, clientToken, 1000, "{", " ", " ", " ", " "); !strings.Contains(status, "400") {
		t.Errorf("a trickling body: %q", status)
	}
	if status, took := slowClient(t, h, "wrong", 1000, "{"); !strings.Contains(status, "401") || took > 10*time.Second {
		t.Errorf("an unread body: %q after %s", status, took)
	}
}
