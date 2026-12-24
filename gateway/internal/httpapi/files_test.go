package httpapi_test

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
)

func TestFileLifecycle(t *testing.T) {
	t.Parallel()
	h := newHarness(t)
	content := strings.Repeat("ANSWERMARKER\x00\xff", 100_000)
	h.answersWith(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/content") {
			_, _ = io.WriteString(w, content)
			return
		}
		_, _ = io.WriteString(w, `{ "id":"file-1", "object":"file" }`)
	})
	other := map[string]string{"Authorization": "Bearer " + otherToken}

	upload, contentType := multipartBody(t, field{"file", "x", strings.Repeat("x", 2<<20)})
	got := h.do(http.MethodPost, "/v1/files?purpose=x&secret=y", upload, map[string]string{"Content-Type": contentType})
	if got.status != http.StatusOK || got.body != `{ "id":"file-1", "object":"file" }` {
		t.Fatalf("%d %s", got.status, got.body)
	}
	if up := h.requests()[0]; up.body != upload || up.query != "purpose=x" {
		t.Error("the upload arrived changed")
	}

	foreign := []struct{ method, path string }{
		{http.MethodGet, "/v1/files/file-1"}, {http.MethodGet, "/v1/files/file-1/content"}, {http.MethodDelete, "/v1/files/file-1"},
	}
	for _, r := range foreign {
		if got := h.do(r.method, r.path, "", other); got.status != http.StatusNotFound {
			t.Errorf("another project: %s %s answered %d", r.method, r.path, got.status)
		}
	}
	for _, id := range []string{"file-2", "..%2Fmodels", "a%00b"} {
		if got := h.do(http.MethodGet, "/v1/files/"+id, "", nil); got.status != http.StatusNotFound {
			t.Errorf("%s answered %d", id, got.status)
		}
	}
	if n := len(h.requests()); n != 1 {
		t.Fatalf("%d refused requests reached the provider", n-1)
	}

	if got := h.do(http.MethodGet, "/v1/files/file-1/content", "", nil); got.body != content {
		t.Errorf("%d bytes arrived", len(got.body))
	}
	if got := h.do(http.MethodDelete, "/v1/files/file-1", "", nil); got.status != http.StatusOK {
		t.Errorf("delete: %d", got.status)
	}
	if got := h.do(http.MethodGet, "/v1/files/file-1", "", nil); got.status != http.StatusNotFound {
		t.Errorf("a deleted file answered %d", got.status)
	}

	h.token().Limits.AllowedConnections = []domain.ID{"id-gemini"}
	if got := h.do(http.MethodGet, "/v1/files", "", nil); got.status != http.StatusForbidden || !strings.Contains(got.body, `Token \"ci\"`) {
		t.Errorf("%d %s", got.status, got.body)
	}
}

func TestUnclaimedUploadIsUndone(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		claim   error
		deleted bool
	}{
		"database down":       {errors.New("down"), true},
		"taken by another id": {gateway.ErrFileTaken, false},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.files.claimErr = tt.claim
			h.answers(http.StatusOK, "application/json", `{"id":"file-1"}`)
			upload, contentType := multipartBody(t, field{"file", "x", "y"})
			got := h.do(http.MethodPost, "/v1/files", upload, map[string]string{"Content-Type": contentType})
			if got.status != http.StatusServiceUnavailable {
				t.Errorf("%d %s", got.status, got.body)
			}
			deleted := slices.ContainsFunc(h.requests(), func(r received) bool {
				return r.method == http.MethodDelete && r.path == "/v1/files/file-1"
			})
			if deleted != tt.deleted {
				t.Errorf("deleted = %v", deleted)
			}
		})
	}
}

// fakeAccount lists files in pages, as OpenAI does.
func fakeAccount(ids []string, pageSize int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		start := slices.Index(ids, r.URL.Query().Get("after")) + 1
		end := min(start+pageSize, len(ids))
		var items []string
		for _, id := range ids[start:end] {
			items = append(items, fmt.Sprintf(`{"id":%q}`, id))
		}
		_, _ = fmt.Fprintf(w, `{"object":"list","data":[%s],"has_more":%v}`, strings.Join(items, ","), end < len(ids))
	}
}

func TestFileList(t *testing.T) {
	t.Parallel()
	const empty = `{"object":"list","data":[],"first_id":null,"last_id":null,"has_more":false}`
	mine := func(more bool, ids ...string) string {
		items := make([]string, len(ids))
		for i, id := range ids {
			items[i] = `{"id":"` + id + `"}`
		}
		return fmt.Sprintf(`{"object":"list","data":[%s],"first_id":%q,"last_id":%q,"has_more":%v}`, strings.Join(items, ","), ids[0], ids[len(ids)-1], more)
	}
	tests := []struct {
		name, query string
		owned       []string
		status      int
		want        string
	}{
		{"nothing", "", nil, 200, empty},
		{"behind foreign pages", "", []string{"f6", "f8"}, 200, mine(false, "f6", "f8")},
		{"limit reached", "?limit=2", []string{"f1", "f5", "f8"}, 200, mine(true, "f1", "f5")},
		{"limit reached at the end", "?limit=2", []string{"f1", "f5"}, 200, mine(false, "f1", "f5")},
		{"next page", "?limit=2&after=f5", []string{"f1", "f5", "f8"}, 200, mine(false, "f8")},
		{"foreign cursor", "?after=f2", []string{"f1"}, 400, "after"},
		{"bad limit", "?limit=0", nil, 400, "limit"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.own("project", tt.owned...)
			h.own("other", "f2", "f3")
			h.answersWith(fakeAccount([]string{"f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8"}, 3))
			got := h.do(http.MethodGet, "/v1/files"+tt.query, "", nil)
			if got.status != tt.status || (tt.status == 200 && got.body != tt.want) || !strings.Contains(got.body, tt.want) {
				t.Errorf("got  %d %s\nwant %s", got.status, got.body, tt.want)
			}
			if len(h.recorder.records) != 1 {
				t.Errorf("%d records", len(h.recorder.records))
			}
		})
	}
	h := newHarness(t)
	h.files.readErr = errors.New("down")
	h.answersWith(fakeAccount([]string{"f1"}, 3))
	if got := h.do(http.MethodGet, "/v1/files", "", nil); got.status != http.StatusServiceUnavailable {
		t.Errorf("unreadable owners answered %d %s", got.status, got.body)
	}
}

func TestFileReferences(t *testing.T) {
	t.Parallel()
	escaped := "file_i\\" + "u0064" // file_id with an escaped letter
	tests := []struct {
		name, route, model, extra string
		want                      int
	}{
		{"own file", "/v1/responses", "gpt-6", `,"x":[{"type":"input_file","file_id":"mine"}]`, 200},
		{"foreign file", "/v1/responses", "gpt-6", `,"x":[{"type":"input_file","file_id":"theirs"}]`, 400},
		{"image", "/v1/responses", "gpt-6", `,"x":[{"type":"input_image","file_id":"theirs"}]`, 400},
		{"tool resources", "/v1/responses", "gpt-6", `,"tools":[{"type":"code_interpreter","container":{"type":"auto","file_ids":["mine","theirs"]}}]`, 400},
		{"chat", "/v1/chat/completions", "gpt-6", `,"x":[{"type":"file","file":{"file_id":"theirs"}}]`, 400},
		{"image mask", "/v1/images/generations", "gpt-6", `,"mask":{"file_id":"theirs"}`, 400},
		{"escaped key", "/v1/responses", "gpt-6", `,"x":{"` + escaped + `":"theirs"}`, 400},
		{"repeated key", "/v1/responses", "gpt-6", `,"x":{"file_id":"theirs","file_id":"mine"}`, 400},
		{"nonsense id", "/v1/responses", "gpt-6", `,"x":{"file_id":"a/../b"}`, 400},
		{"citation in the history", "/v1/responses", "gpt-6", `,"x":[{"annotations":[{"type":"container_file_citation","file_id":"theirs"}]}]`, 200},
		{"schema", "/v1/responses", "gpt-6", `,"tools":[{"parameters":{"properties":{"file_id":{"type":"string"}},"required":["file_id"]}}]`, 200},
		{"label", "/v1/responses", "gpt-6", `,"metadata":{"file_id":"theirs"}`, 200},
		{"other provider", "/v1/chat/completions", "llama", `,"x":{"file_id":"theirs"}`, 200},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.own("project", "mine")
			h.own("other", "theirs")
			h.answers(http.StatusOK, "application/json", responsesAnswer)
			got := h.post(tt.route, bodyFor(tt.route, tt.model, tt.extra))
			if got.status != tt.want || (tt.want == 400) != (len(h.requests()) == 0) {
				t.Errorf("%d %s", got.status, got.body)
			}
			if h.files.lookups > 1 {
				t.Errorf("%d lookups for one request", h.files.lookups)
			}
		})
	}
	h := newHarness(t)
	h.files.readErr = errors.New("down")
	if got := h.post("/v1/responses", `{"model":"gpt-6","x":{"file_id":"mine"}}`); got.status != http.StatusServiceUnavailable {
		t.Errorf("unreadable owners answered %d", got.status)
	}
}

func TestFileReferencesInForms(t *testing.T) {
	t.Parallel()
	model, image := field{"model", "", "openai/gpt-image"}, field{"image", "a.png", `{"file_id":"theirs"}`}
	tests := []struct {
		name   string
		fields []field
		want   int
	}{
		{"file content is not inspected", []field{model, image}, 200},
		{"own file", []field{{"image[file_id]", "", "mine"}, model}, 200},
		{"foreign file", []field{{"image[file_id]", "", "theirs"}, model}, 400},
		{"foreign file as JSON", []field{{"mask", "", `{"file_id":"theirs"}`}, model}, 400},
		{"too late to check", []field{model, image, {"mask", "", `{"file_id":"mine"}`}}, 400},
		{"prompt", []field{model, {"prompt", "", "describe file_id theirs"}}, 200},
		{"huge text", []field{model, {"prompt", "", strings.Repeat("a", 1<<20) + "b"}}, 0},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			h := newHarness(t)
			h.own("project", "mine")
			h.own("other", "theirs")
			h.answers(http.StatusOK, "application/json", "{}")
			body, contentType := multipartBody(t, tt.fields...)
			got := h.do(http.MethodPost, "/v1/images/edits", body, map[string]string{"Content-Type": contentType})
			if tt.want == 0 && got.status < 400 || tt.want != 0 && got.status != tt.want {
				t.Errorf("%d %s", got.status, got.body)
			}
		})
	}
}
