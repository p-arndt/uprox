package httpapi_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

type field struct{ name, file, value string }

func multipartBody(t *testing.T, fields ...field) (body, contentType string) {
	t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for _, f := range fields {
		var part io.Writer
		var err error
		if f.file != "" {
			part, err = w.CreateFormFile(f.name, f.file)
		} else {
			part, err = w.CreateFormField(f.name)
		}
		if err != nil {
			t.Fatal(err)
		}
		_, _ = io.WriteString(part, f.value)
	}
	_ = w.Close()
	return buf.String(), w.FormDataContentType()
}

func readParts(t *testing.T, r received) []field {
	t.Helper()
	_, params, err := mime.ParseMediaType(r.header.Get("Content-Type"))
	if err != nil {
		t.Fatal(err)
	}
	var out []field
	reader := multipart.NewReader(strings.NewReader(r.body), params["boundary"])
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			return out
		}
		if err != nil {
			t.Fatalf("provider got a broken form: %v", err)
		}
		data, _ := io.ReadAll(part)
		out = append(out, field{part.FormName(), part.FileName(), string(data)})
	}
}

func TestForms(t *testing.T) {
	t.Parallel()
	file := field{"file", "a \"b\".wav", strings.Repeat("sound\r\n--x", 50_000)}
	tests := []struct {
		name   string
		model  string
		fields []field
		hosts  []string
	}{
		{"model first", "openai/whisper-1", []field{{"model", "", "openai/whisper-1"}, file, {"language", "", "de"}}, []string{"api.openai.com"}},
		{"model last", "openai/whisper-1", []field{file, {"language", "", "de"}, {"model", "", "openai/whisper-1"}}, []string{"api.openai.com"}},
		{"failover replays the file", "audio", []field{{"model", "", "audio"}, file}, []string{"api.openai.com", "local.test"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answersWith(func(w http.ResponseWriter, r *http.Request) {
				if len(tt.hosts) > 1 && r.Header.Get("X-Test-Host") == tt.hosts[0] {
					w.WriteHeader(http.StatusBadGateway)
					return
				}
				w.Header().Set("Content-Type", "text/plain")
				_, _ = io.WriteString(w, "ANSWERMARKER")
			})
			body, contentType := multipartBody(t, tt.fields...)
			got := h.do(http.MethodPost, "/v1/audio/transcriptions", body, map[string]string{"Content-Type": contentType})
			if got.status != http.StatusOK || got.body != answer || got.header.Get("Content-Type") != "text/plain" {
				t.Fatalf("%d %s", got.status, got.body)
			}
			seen := h.requests()
			if len(seen) != len(tt.hosts) {
				t.Fatalf("%d requests", len(seen))
			}
			for i, r := range seen {
				if r.host != tt.hosts[i] || r.path != "/v1/audio/transcriptions" {
					t.Errorf("request %d went to %s%s", i, r.host, r.path)
				}
				parts := readParts(t, r)
				if len(parts) != len(tt.fields) {
					t.Fatalf("%d parts", len(parts))
				}
				for n, want := range tt.fields {
					if want.name == "model" {
						want.value = strings.TrimPrefix(strings.Replace(want.value, "audio", "whisper", 1), "openai/")
					}
					if parts[n] != want {
						t.Errorf("part %d is %s %q with %d bytes", n, parts[n].name, parts[n].file, len(parts[n].value))
					}
				}
			}
			if rec := h.lastRecord(); rec.Cost != nil || rec.Status != domain.StatusOK {
				t.Errorf("record %+v", rec)
			}
		})
	}
}

func TestFormsThatAreRefused(t *testing.T) {
	t.Parallel()
	model := field{"model", "", "openai/whisper-1"}
	tests := map[string]struct {
		fields []field
		want   string
	}{
		"no model":            {[]field{{"file", "a", "x"}}, "Missing required field"},
		"two models":          {[]field{model, {"file", "a", "x"}, {"model", "", "gpt-4o"}}, "twice"},
		"model is a long lie": {[]field{{"model", "", strings.Repeat("a", 5000)}}, "Invalid model name"},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "text/plain", "x")
			body, contentType := multipartBody(t, tt.fields...)
			got := h.do(http.MethodPost, "/v1/audio/transcriptions", body, map[string]string{"Content-Type": contentType})
			if got.status != http.StatusBadRequest || !strings.Contains(got.body, tt.want) {
				t.Errorf("%d %s", got.status, got.body)
			}
		})
	}
}

func TestAzureAudioUsesTheDeploymentAddress(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.snap.Connections = append(h.snap.Connections, &domain.Connection{
		ID: "az", Slug: "azure", Provider: domain.ProviderAzure, BaseURL: "https://x.openai.azure.com", EncryptedKey: "sealed:" + providerKey,
	})
	h.answers(http.StatusOK, "application/json", `{"text":"x"}`)
	body, contentType := multipartBody(t, field{"model", "", "azure/whisper"})
	h.do(http.MethodPost, "/v1/audio/transcriptions", body, map[string]string{"Content-Type": contentType})
	if r := h.requests()[0]; r.path != "/openai/deployments/whisper/audio/transcriptions" || !strings.HasPrefix(r.query, "api-version=") {
		t.Errorf("went to %s?%s", r.path, r.query)
	}
}

func TestEmbeddings(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	const native = `{"object":"list","data":[{"object":"embedding","index":0,"embedding":[1]}],"usage":{"prompt_tokens":20}}`
	h.answers(http.StatusOK, "application/json", native)
	if got := h.post("/v1/embeddings", `{"model":"gpt-6","input":"PROMPTMARKER"}`); got.body != native {
		t.Errorf("%d %s", got.status, got.body)
	}
	checkBilled(t, h.lastRecord())

	h.answers(http.StatusOK, "application/json", `{"embeddings":[{"values":[1,2]}],"usageMetadata":{"promptTokenCount":20}}`)
	got := h.post("/v1/embeddings", `{"model":"gemini-pro","input":"PROMPTMARKER","encoding_format":"base64","user":"u"}`)
	if got.status != http.StatusOK || !strings.Contains(got.body, `"embedding":"AACAPwAAAEA="`) || got.header.Get("X-Uprox-Dropped-Params") != "user" {
		t.Errorf("%d %s", got.status, got.body)
	}
	if r := h.requests()[1]; r.path != "/v1beta/models/gemini-pro:batchEmbedContents" {
		t.Errorf("went to %s", r.path)
	}
	checkBilled(t, h.lastRecord())
}

func TestNativeGemini(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, path, body, wantPath, wantQuery, wantBody string
		endpoint                                        domain.Endpoint
	}{
		{"generate", "gemini-pro:generateContent", `{"contents": [ ]}`, "gemini-pro:generateContent", "", `{"contents": [ ]}`, domain.EndpointGenerate},
		{"key stays here", "gemini-pro:streamGenerateContent?alt=sse&key=" + clientToken, `{}`, "gemini-pro:streamGenerateContent", "alt=sse", `{}`, domain.EndpointGenerate},
		{"slug", "gemini/gemini-pro:generateContent", `{}`, "gemini-pro:generateContent", "", `{}`, domain.EndpointGenerate},
		{"count", "gemini-pro:countTokens", `{"generateContentRequest":{"model":"models/other"}}`, "gemini-pro:countTokens", "", `{"generateContentRequest":{"model":"models/gemini-pro"}}`, domain.EndpointGenerate},
		{"embed", "gemini-pro:embedContent", `{"model":"models/other"}`, "gemini-pro:embedContent", "", `{"model":"models/gemini-pro"}`, domain.EndpointEmbeddings},
		{"batch", "gemini-pro:batchEmbedContents", `{"requests":[{"model":"models/other","x":1},{}]}`, "gemini-pro:batchEmbedContents", "", `{"requests":[{"model":"models/gemini-pro","x":1},{"model":"models/gemini-pro"}]}`, domain.EndpointEmbeddings},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.answers(http.StatusOK, "application/json", geminiAnswer)
			got := h.do(http.MethodPost, "/v1beta/models/"+tt.path, tt.body, map[string]string{"Authorization": "", "X-Goog-Api-Key": clientToken})
			if got.status != http.StatusOK || got.body != geminiAnswer {
				t.Fatalf("%d %s", got.status, got.body)
			}
			r := h.requests()[0]
			if r.path != "/v1beta/models/"+tt.wantPath || r.query != tt.wantQuery || r.body != tt.wantBody {
				t.Errorf("provider got %s?%s %s", r.path, r.query, r.body)
			}
			if rec := h.lastRecord(); rec.Endpoint != tt.endpoint {
				t.Errorf("endpoint %s", rec.Endpoint)
			}
		})
	}
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", "{}")
	for path, want := range map[string]int{
		"gemini-pro:tunedModels": 400, "gemini-pro": 400, "claude-opus:generateContent": 400,
		"gemini/..:generateContent": 400, "gemini/x%2Fy:generateContent": 400,
	} {
		if got := h.post("/v1beta/models/"+path, `{}`); got.status != want {
			t.Errorf("%s: %d %s", path, got.status, got.body)
		}
	}
	if len(h.requests()) != 0 {
		t.Errorf("the provider was called: %+v", h.requests())
	}
}

func TestNativeGeminiModelList(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.AllowedModels = []string{"gemini-*"}
	h.answers(http.StatusOK, "application/json", `{"models":[{"name":"models/gemini-pro","x":1},{"name":"models/gemma"}],"nextPageToken":"n"}`)
	got := h.do(http.MethodGet, "/v1beta/models?pageSize=5&key=k", "", nil)
	if got.body != `{"models":[{"name":"models/gemini-pro","x":1}],"nextPageToken":"n"}` || h.requests()[0].query != "pageSize=5" {
		t.Errorf("%d %s", got.status, got.body)
	}
	if got := h.do(http.MethodGet, "/v1beta/models/gemma", "", nil); got.status != http.StatusNotFound {
		t.Errorf("a hidden model answered %d", got.status)
	}
}

func TestCutDownloadIsNoticed(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answersWith(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = io.WriteString(w, "half")
		_ = http.NewResponseController(w).Flush()
		panic(http.ErrAbortHandler)
	})
	h.own("project", "f")
	req, _ := http.NewRequestWithContext(t.Context(), http.MethodGet, h.url+"/v1/files/f/content", nil)
	req.Header.Set("X-Api-Key", clientToken)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if _, err := io.ReadAll(resp.Body); err == nil {
		t.Error("a truncated file looked complete")
	}
}

func TestRealtime(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.answers(http.StatusOK, "application/json", `{"value":"ek"}`)
	const session = `{"session":{"type":"realtime","model":"openai/gpt-rt","audio":{"input":{"transcription":{"model":"%s"}}}}}`
	if got := h.post("/v1/realtime/client_secrets", fmt.Sprintf(session, "gpt-t")); got.status != http.StatusOK {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if !strings.Contains(h.requests()[0].body, `"model":"gpt-rt"`) {
		t.Errorf("provider got %s", h.requests()[0].body)
	}
	if got := h.post("/v1/realtime/client_secrets", `{"session":{}}`); got.status != http.StatusBadRequest {
		t.Errorf("no model: %d", got.status)
	}
	h.token().Limits.AllowedModels = []string{"gpt-rt"}
	if got := h.post("/v1/realtime/client_secrets", fmt.Sprintf(session, "gpt-t")); got.status != http.StatusForbidden {
		t.Errorf("a second model slipped past the allowlist: %d", got.status)
	}
}

func TestCountTokens(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	h.token().Limits.DailyBudget = new(domain.USD(0))
	h.answers(http.StatusOK, "application/json", `{"input_tokens":3}`)
	got := h.post("/v1/messages/count_tokens", bodyFor("/v1/messages", "anthropic/claude-opus", ""))
	if got.status != http.StatusOK || h.requests()[0].path != "/v1/messages/count_tokens" {
		t.Errorf("%d %s", got.status, got.body)
	}
	if rec := h.lastRecord(); rec.Cost != nil {
		t.Errorf("counting was billed: %+v", rec)
	}
}

func modelIDs(t *testing.T, body string) []string {
	t.Helper()
	var doc struct {
		Data []struct {
			ID   string `json:"id"`
			Name string `json:"model_name"`
		} `json:"data"`
	}
	if err := json.Unmarshal([]byte(body), &doc); err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, m := range doc.Data {
		out = append(out, m.ID+m.Name)
	}
	return out
}

func TestModels(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	all := "[audio smart gpt-6 openai/gpt-6 local/gpt-6 gpt-6-mini claude-opus gemini-pro llama]"
	openAI := h.do(http.MethodGet, "/v1/models", "", nil)
	if got := fmt.Sprint(modelIDs(t, openAI.body)); got != all || !strings.Contains(openAI.body, `"object":"list"`) {
		t.Errorf("got  %s\nwant %s", got, all)
	}
	anthropic := h.do(http.MethodGet, "/v1/models", "", map[string]string{"Anthropic-Version": "2023-06-01"})
	if !strings.Contains(anthropic.body, `"has_more":false`) || !strings.Contains(anthropic.body, `"last_id":"llama"`) {
		t.Error(anthropic.body)
	}
	h.token().Limits.AllowedModels = []string{"gpt-6"}
	h.token().Limits.AllowedConnections = []domain.ID{"id-openai"}
	info := h.do(http.MethodGet, "/v1/model/info", "", nil)
	if got := fmt.Sprint(modelIDs(t, info.body)); got != "[smart gpt-6]" || !strings.Contains(info.body, `"input_cost_per_token":0.001,`) {
		t.Errorf("%s %s", got, info.body)
	}
}
