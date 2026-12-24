package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const contentTypeJSON = "application/json"

func writeJSON(w http.ResponseWriter, status int, doc any) {
	body, err := json.Marshal(doc)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", contentTypeJSON)
	w.WriteHeader(status)
	_, _ = newPacedWriter(w).Write(body)
}

// writeError is the one place where errors become responses.
func writeError(w http.ResponseWriter, r *http.Request, format llm.Format, err error) {
	f := describe(err)
	for name, values := range f.header {
		w.Header()[name] = values
	}
	body := f.raw
	if body == nil || w.Header().Get("Content-Type") == "" {
		body = f.body(format, metaFrom(r.Context()).requestID)
		w.Header().Set("Content-Type", contentTypeJSON)
	}
	w.WriteHeader(f.status)
	_, _ = newPacedWriter(w).Write(body)
}

func typeName(v any) string { return fmt.Sprintf("%T", v) }
