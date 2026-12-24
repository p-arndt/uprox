package httpapi

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/catalog"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/gateway/metrics"
	"github.com/p-arndt/uprox/gateway/internal/upstream"
)

// InternalOptions configures the API for the console.
type InternalOptions struct {
	Inspector *gateway.Inspector
	Metrics   *metrics.Metrics
	// Secret is shared with the console. An empty secret refuses everyone.
	Secret string
	Log    *slog.Logger
}

type internalAPI struct{ InternalOptions }

// NewInternal builds the handler for the internal listener.
func NewInternal(opts InternalOptions) http.Handler {
	a := &internalAPI{opts}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /internal/tokens/{id}/effective", limitsHandler(a, a.Inspector.TokenLimits))
	mux.HandleFunc("GET /internal/projects/{id}/effective", limitsHandler(a, a.Inspector.ProjectLimits))
	mux.HandleFunc("POST /internal/connections/{id}/test", a.testConnection)
	mux.HandleFunc("GET /internal/models", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"connections": a.Inspector.AllModels()})
	})
	mux.HandleFunc("GET /internal/metrics", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
		_, _ = a.Metrics.WriteTo(newPacedWriter(w))
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, _ *http.Request) {
		writeProblem(w, http.StatusNotFound, "Unknown route")
	})
	return &middleware{
		next: requireSecret(opts.Secret, mux), log: opts.Log,
		onPanic: func(w http.ResponseWriter, _ *http.Request) {
			writeProblem(w, http.StatusInternalServerError, "Internal gateway error")
		},
	}
}

func writeProblem(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func requireSecret(secret string, next http.Handler) http.Handler {
	// The console trims the variable as well. Hashes have equal lengths, so the
	// comparison does not tell how long the secret is.
	secret = strings.TrimSpace(secret)
	want := sha256.Sum256([]byte(secret))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		given, isBearer := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		got := sha256.Sum256([]byte(given))
		if secret == "" || !isBearer || subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
			writeProblem(w, http.StatusUnauthorized, "Invalid internal secret")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func limitsHandler(a *internalAPI, explain func(context.Context, domain.ID) (*gateway.EffectiveLimits, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		out, err := explain(r.Context(), domain.ID(r.PathValue("id")))
		if err != nil {
			a.fail(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, out)
	}
}

func (a *internalAPI) fail(w http.ResponseWriter, r *http.Request, err error) {
	e := apierr.From(err)
	if e.Err != nil {
		a.Log.ErrorContext(r.Context(), "internal request failed", "error", e)
	}
	writeProblem(w, e.Kind.Status(), e.Message)
}

// testConnection answers 200 for a failed test as well: the question was
// answered, and the console shows the reason.
func (a *internalAPI) testConnection(w http.ResponseWriter, r *http.Request) {
	models, err := a.Inspector.TestConnection(r.Context(), domain.ID(r.PathValue("id")))
	if e, ok := errors.AsType[*apierr.Error](err); ok {
		a.fail(w, r, e)
		return
	}
	if err != nil {
		a.Log.InfoContext(r.Context(), "connection test failed", "connection_id", r.PathValue("id"), "error", err)
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "error": explainTest(err)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "models": models})
}

// explainTest says what an administrator can do. It leaves out the provider's own
// text, which can quote part of the key.
func explainTest(err error) string {
	status, isStatus := errors.AsType[*catalog.StatusError](err)
	switch {
	case isStatus && (status.Status == http.StatusUnauthorized || status.Status == http.StatusForbidden):
		return "The provider rejected the key"
	case isStatus:
		return fmt.Sprintf("The provider answered with status %d", status.Status)
	case errors.Is(err, upstream.ErrBlockedAddress):
		return "The gateway is not allowed to call this address"
	case errors.Is(err, context.DeadlineExceeded):
		return "The provider did not answer in time"
	case errors.Is(err, catalog.ErrKey):
		return "The stored key cannot be decrypted; check that ENCRYPTION_KEY is the same in both services"
	case errors.Is(err, catalog.ErrAnswer):
		return "The address answers, but not with a list of models"
	case errors.Is(err, catalog.ErrAddress):
		return "The base URL is not valid"
	}
	return "The provider could not be reached"
}
