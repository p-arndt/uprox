package gateway

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// statusClientClosed is recorded when the client went away; nobody receives it.
const statusClientClosed = 499

// UpstreamError is an error answer from a provider.
type UpstreamError struct {
	Status int
	// Message is the provider's own explanation, or a generic one.
	Message string
	// Header holds the headers that may be passed on.
	Header http.Header
	// Body is the provider's body when it is already in the client's format,
	// else nil.
	Body []byte
}

func (e *UpstreamError) Error() string {
	// The provider's message may quote the prompt, so it stays out of an error
	// text that ends up in logs.
	return "provider answered with an error status"
}

// Detail is the private cause of an *apierr.Error that the request log shows word
// for word. It may name figures that the client must not learn.
type Detail string

func (d Detail) Error() string { return string(d) }

// answeredError marks a failure after the provider did its work. Another target
// would do the same work again, and the first one is paid for.
type answeredError struct{ error }

func (e answeredError) Unwrap() error { return e.error }

// errCannotReplay stops fallbacks once a streamed upload has been consumed.
var errCannotReplay = errors.New("request body cannot be sent twice")

// retryable reports whether another target may succeed where this one failed.
func retryable(err error) bool {
	if _, ok := errors.AsType[answeredError](err); ok {
		return false
	}
	if e, ok := errors.AsType[*UpstreamError](err); ok {
		return e.Status == http.StatusRequestTimeout || e.Status == http.StatusTooManyRequests || e.Status >= 500
	}
	e, ok := errors.AsType[*apierr.Error](err)
	return ok && e.Kind == apierr.UpstreamUnavailable
}

// classify turns an error into the outcome that is recorded.
func classify(err error) (domain.RequestStatus, int, string) {
	if e, ok := errors.AsType[*UpstreamError](err); ok {
		return domain.StatusError, e.Status, "provider error"
	}
	e := apierr.From(err)
	if detail, ok := errors.AsType[Detail](e.Err); ok {
		return domain.StatusDenied, e.Kind.Status(), string(detail)
	}
	switch e.Kind {
	case apierr.PermissionDenied, apierr.BudgetExceeded, apierr.RateLimited, apierr.Unauthenticated:
		return domain.StatusDenied, e.Kind.Status(), e.Message
	case apierr.InvalidRequest, apierr.TooLarge:
		// The message can quote the body. The name of the field is enough to find it.
		if isFieldPath(e.Param) {
			return domain.StatusError, e.Kind.Status(), "invalid request: " + e.Param
		}
		return domain.StatusError, e.Kind.Status(), "invalid request"
	default:
		return domain.StatusError, e.Kind.Status(), e.Message
	}
}

const maxFieldPath = 64

// isFieldPath keeps out keys that a client made up from its own data.
func isFieldPath(s string) bool {
	return s != "" && len(s) <= maxFieldPath && !strings.ContainsFunc(s, func(r rune) bool {
		return (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') && !strings.ContainsRune("_.[]", r)
	})
}

const maxErrorMessage = 2000

// providerMessage finds the explanation in the error shapes providers use.
func providerMessage(body []byte) string {
	var list []json.RawMessage
	if json.Unmarshal(body, &list) == nil && len(list) > 0 {
		body = list[0]
	}
	var doc struct {
		Error   json.RawMessage `json:"error"`
		Message string          `json:"message"`
	}
	// A partial decode is fine: whatever could be read is used.
	_ = json.Unmarshal(body, &doc)
	var nested struct {
		Message string `json:"message"`
	}
	var text string
	switch {
	case json.Unmarshal(doc.Error, &nested) == nil && nested.Message != "":
		text = nested.Message
	case json.Unmarshal(doc.Error, &text) == nil && text != "":
	default:
		text = doc.Message
	}
	text = strings.TrimSpace(text)
	if len(text) > maxErrorMessage {
		text = strings.ToValidUTF8(text[:maxErrorMessage], "")
	}
	return text
}
