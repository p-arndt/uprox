package gateway

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"slices"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
)

func FuzzEventReader(f *testing.F) {
	for _, seed := range []string{"data: a\n\n", ": c\r\n\r\nevent: x\r\ndata: {}\r\n\r\n", "\n\n\n", "data:a\ndata:b", "data"} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, in []byte) {
		r := newEventReader(bytes.NewReader(in))
		var out []byte
		for {
			raw, _, err := r.next()
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, raw...)
		}
		if !bytes.Equal(in, out) {
			t.Fatalf("%q became %q", in, out)
		}
	})
}

func FuzzProviderMessage(f *testing.F) {
	for _, seed := range []string{`{"error":{"message":"a"}}`, `[{"error":"b"}]`, `{"message":"c"}`, `[]`, `{"error":5}`} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, in []byte) {
		if got := providerMessage(in); len(got) > maxErrorMessage {
			t.Fatalf("%d bytes", len(got))
		}
	})
}

func FuzzPinModels(f *testing.F) {
	for _, seed := range []string{`{"model":"a"}`, `{"requests":[{"model":"b"}]}`, `{"generateContentRequest":{}}`, `{"requests":5}`} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, in []byte) {
		doc, err := rawjson.Parse(in)
		if err != nil {
			return
		}
		out, err := pinModels(doc, "models/x")
		if err != nil {
			return
		}
		pinned, err := rawjson.Parse(out)
		if err != nil {
			t.Fatalf("%q became %q", in, out)
		}
		if got, ok := pinned.String("model"); pinned.Has("model") && (!ok || got != "models/x") {
			t.Fatalf("model %q in %q", got, out)
		}
	})
}

func FuzzFileReferences(f *testing.F) {
	for _, seed := range []string{`{"a":[{"file_id":"x"}]}`, `{"file_ids":["a",["b"]]}`, `{"metadata":{"file_id":"x"}}`, `{"file_id":1e999}`, `[]`} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, in []byte) {
		_, err := fileReferences(in)
		if err != nil && json.Valid(in) {
			t.Fatalf("valid JSON %q: %v", in, err)
		}
		// an id that is added must be found, whatever surrounds it
		doc, err := rawjson.Parse(in)
		if err != nil || doc.Has("probe") {
			return
		}
		ids, err := fileReferences(doc.Set("probe", []byte(`{"file_id":"needle"}`)))
		if err != nil || !slices.Contains(ids, "needle") {
			t.Fatalf("%q: %v, %v", in, ids, err)
		}
	})
}

func FuzzForm(f *testing.F) {
	part := func(name, value string) string {
		return "--b\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n"
	}
	f.Add(part("model", "m") + part("file", "x") + "--b--")
	f.Add(part("file", "--c") + part("model", "m") + "--b--")
	f.Add("--b--")
	f.Fuzz(func(t *testing.T, in string) {
		form, err := readForm(strings.NewReader(in), "multipart/form-data; boundary=b")
		if err != nil {
			return
		}
		w := newPartWriter()
		body, _ := form.encode(w, "NEW")
		out, err := io.ReadAll(body)
		if err != nil {
			return
		}
		models := 0
		r := multipart.NewReader(bytes.NewReader(out), w.mw.Boundary())
		for {
			p, err := r.NextRawPart()
			if errors.Is(err, io.EOF) {
				break
			}
			if err != nil {
				t.Fatalf("%q became %q: %v", in, out, err)
			}
			if p.FormName() == "model" {
				models++
				if value, _ := io.ReadAll(p); string(value) != "NEW" {
					t.Fatalf("model %q", value)
				}
			}
		}
		if models != 1 {
			t.Fatalf("%d models in %q", models, out)
		}
	})
}

func TestPromptSizeDiscountsMedia(t *testing.T) {
	t.Parallel()
	text := strings.Repeat("some words ", 1000)
	if got := promptSize([]byte(text)); got != len(text) {
		t.Errorf("text of %d bytes counts as %d", len(text), got)
	}
	if got := promptSize([]byte(`{"d":"` + strings.Repeat("A", 800_000) + `"}`)); got != 100_000+8 {
		t.Errorf("media counts as %d", got)
	}
}
