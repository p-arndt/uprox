package gemini_test

import (
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
)

func TestEmbeddingsRequest(t *testing.T) {
	t.Parallel()
	path, body, err := gemini.EmbeddingsRequest([]byte(`{"model":"gemini-embedding-001","input":["a","b"],"dimensions":8}`))
	if err != nil {
		t.Fatal(err)
	}
	one := `{"model":"models/gemini-embedding-001","content":{"parts":[{"text":"%"}]},"embedContentConfig":{"outputDimensionality":8}}`
	want := `{"requests":[` + strings.Replace(one, "%", "a", 1) + "," + strings.Replace(one, "%", "b", 1) + "]}"
	if path != "/models/gemini-embedding-001:batchEmbedContents" || string(body) != want {
		t.Errorf("%s %s", path, body)
	}
	for _, bad := range []string{
		`{"model":"m","input":[1,2]}`,
		`{"model":"m","input":[]}`,
		`{"model":"m","input":[null]}`,
		`{"model":"../x","input":"a"}`,
		`{"model":"m","input":"a","dimensions":0}`,
		`{"model":"m","input":"a","encoding_format":"hex"}`,
		`not json`,
	} {
		if _, _, err := gemini.EmbeddingsRequest([]byte(bad)); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
}

func TestEmbeddingsResponse(t *testing.T) {
	t.Parallel()
	got, err := gemini.EmbeddingsResponse("m", []byte(`{"embeddings":[{"values":[1,-2]}],"usageMetadata":{"promptTokenCount":3}}`))
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct{ format, want string }{
		{"float", `"embedding":[1,-2]`},
		{"base64", `"embedding":"AACAPwAAAMA="`},
	}
	for _, tt := range tests {
		out, err := gemini.FormatEmbeddings([]byte(`{"encoding_format":"`+tt.format+`"}`), got)
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{tt.want, `"model":"m"`, `"prompt_tokens":3`, `"object":"list"`} {
			if !strings.Contains(string(out), want) {
				t.Errorf("%s: missing %s in %s", tt.format, want, out)
			}
		}
	}
	if _, err := gemini.EmbeddingsResponse("m", []byte(`{}`)); err == nil {
		t.Error("accepted an empty response")
	}
}

func TestNativeUsage(t *testing.T) {
	t.Parallel()
	usage, ok := gemini.NativeUsage([]byte(`[{"usageMetadata":{"promptTokenCount":1}},{"usageMetadata":{"promptTokenCount":9,"thoughtsTokenCount":2}},{}]`))
	if !ok || usage.Input == nil || *usage.Input != 9 || usage.Output == nil || *usage.Output != 2 || usage.CacheRead != nil {
		t.Errorf("usage = %+v, %v", usage, ok)
	}
	if _, ok := gemini.NativeUsage([]byte(`{"candidates":[]}`)); ok {
		t.Error("found usage where there is none")
	}
}

func FuzzEmbeddings(f *testing.F) {
	f.Add([]byte(`{"model":"m","input":"a","encoding_format":"base64"}`), []byte(`{"embeddings":[{"values":[1]}]}`))
	f.Fuzz(func(_ *testing.T, request, response []byte) {
		_, _, _ = gemini.EmbeddingsRequest(request)
		_, _ = gemini.NativeUsage(response)
		if out, err := gemini.EmbeddingsResponse("m", response); err == nil {
			_, _ = gemini.FormatEmbeddings(request, out)
		}
	})
}
