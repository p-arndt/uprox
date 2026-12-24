package httpapi

import (
	"encoding/json"
	"errors"
	"math"
	"net/http"
	"strconv"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// failure is an error in no particular format.
type failure struct {
	status  int
	kind    apierr.Kind
	message string
	param   string
	header  http.Header
	// raw is a provider body that already has the caller's format.
	raw []byte
}

func describe(err error) failure {
	if e, ok := errors.AsType[*gateway.UpstreamError](err); ok {
		return failure{status: e.Status, kind: kindOf(e.Status), message: e.Message, header: e.Header.Clone(), raw: e.Body}
	}
	e := apierr.From(err)
	f := failure{status: e.Kind.Status(), kind: e.Kind, message: e.Message, param: e.Param, header: make(http.Header)}
	if e.RetryAfter > 0 {
		f.header.Set("Retry-After", strconv.Itoa(int(math.Ceil(e.RetryAfter.Seconds()))))
	}
	return f
}

// kindOf finds the closest kind for a provider's status.
func kindOf(status int) apierr.Kind {
	switch status {
	case http.StatusUnauthorized:
		return apierr.Unauthenticated
	case http.StatusPaymentRequired:
		return apierr.BudgetExceeded
	case http.StatusForbidden:
		return apierr.PermissionDenied
	case http.StatusNotFound:
		return apierr.NotFound
	case http.StatusRequestEntityTooLarge:
		return apierr.TooLarge
	case http.StatusTooManyRequests:
		return apierr.RateLimited
	case http.StatusServiceUnavailable:
		return apierr.Unavailable
	}
	if status >= 500 {
		return apierr.UpstreamUnavailable
	}
	return apierr.InvalidRequest
}

// body renders the error the way the caller's SDK expects it.
func (f failure) body(format llm.Format, requestID string) []byte {
	var doc any
	switch format {
	case llm.FormatMessages:
		doc = map[string]any{
			"type":       "error",
			"error":      map[string]any{"type": anthropicType(f.kind), "message": f.message},
			"request_id": requestID,
		}
	case llm.FormatGemini:
		doc = map[string]any{"error": map[string]any{
			"code": f.status, "message": f.message, "status": geminiStatus(f.kind),
		}}
	default:
		doc = map[string]any{"error": f.openAI()}
	}
	out, _ := json.Marshal(doc) // cannot fail: strings and numbers only
	return out
}

func (f failure) openAI() map[string]any {
	kind, code := openAIType(f.kind)
	out := map[string]any{"message": f.message, "type": kind, "param": nil, "code": nil}
	if f.param != "" {
		out["param"] = f.param
	}
	if code != "" {
		out["code"] = code
	}
	return out
}

// event renders the error for a stream whose headers are already out.
func (f failure) event(format llm.Format, requestID string) []byte {
	ev := sse.Event{Data: f.body(format, requestID)}
	switch format {
	case llm.FormatMessages:
		ev.Name = "error"
	case llm.FormatResponses:
		doc := f.openAI()
		doc["type"] = "error"
		ev.Name = "error"
		ev.Data, _ = json.Marshal(doc) // cannot fail: strings only
	case llm.FormatChat, llm.FormatGemini:
	}
	return sse.Append(nil, ev)
}

func openAIType(k apierr.Kind) (kind, code string) {
	switch k {
	case apierr.InvalidRequest, apierr.TooLarge:
		return "invalid_request_error", ""
	case apierr.Unauthenticated:
		return "authentication_error", "invalid_api_key"
	case apierr.BudgetExceeded:
		return "insufficient_quota", "budget_exceeded"
	case apierr.PermissionDenied:
		return "permission_error", "permission_denied"
	case apierr.NotFound:
		return "invalid_request_error", "not_found"
	case apierr.RateLimited:
		return "rate_limit_error", "rate_limit_exceeded"
	default:
		return "api_error", ""
	}
}

func anthropicType(k apierr.Kind) string {
	switch k {
	case apierr.InvalidRequest:
		return "invalid_request_error"
	case apierr.Unauthenticated:
		return "authentication_error"
	case apierr.BudgetExceeded:
		return "billing_error"
	case apierr.PermissionDenied:
		return "permission_error"
	case apierr.NotFound:
		return "not_found_error"
	case apierr.TooLarge:
		return "request_too_large"
	case apierr.RateLimited:
		return "rate_limit_error"
	case apierr.Unavailable:
		return "overloaded_error"
	default:
		return "api_error"
	}
}

func geminiStatus(k apierr.Kind) string {
	switch k {
	case apierr.InvalidRequest, apierr.TooLarge:
		return "INVALID_ARGUMENT"
	case apierr.Unauthenticated:
		return "UNAUTHENTICATED"
	case apierr.BudgetExceeded:
		return "FAILED_PRECONDITION"
	case apierr.PermissionDenied:
		return "PERMISSION_DENIED"
	case apierr.NotFound:
		return "NOT_FOUND"
	case apierr.RateLimited:
		return "RESOURCE_EXHAUSTED"
	case apierr.UpstreamUnavailable, apierr.Unavailable:
		return "UNAVAILABLE"
	default:
		return "INTERNAL"
	}
}
