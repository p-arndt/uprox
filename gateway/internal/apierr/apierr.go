// Package apierr defines the gateway's own errors, independent of any wire
// format. The HTTP layer renders them in the caller's format.
package apierr

import (
	"errors"
	"fmt"
	"net/http"
	"time"
)

// Kind classifies an error and fixes its HTTP status.
type Kind int

// Error kinds.
const (
	Internal Kind = iota
	InvalidRequest
	Unauthenticated
	BudgetExceeded
	PermissionDenied
	NotFound
	TooLarge
	RateLimited
	UpstreamUnavailable
	Unavailable
)

// Status returns the HTTP status code of the kind.
func (k Kind) Status() int {
	switch k {
	case InvalidRequest:
		return http.StatusBadRequest
	case Unauthenticated:
		return http.StatusUnauthorized
	case BudgetExceeded:
		return http.StatusPaymentRequired
	case PermissionDenied:
		return http.StatusForbidden
	case NotFound:
		return http.StatusNotFound
	case TooLarge:
		return http.StatusRequestEntityTooLarge
	case RateLimited:
		return http.StatusTooManyRequests
	case UpstreamUnavailable:
		return http.StatusBadGateway
	case Unavailable:
		return http.StatusServiceUnavailable
	default:
		return http.StatusInternalServerError
	}
}

// Error is safe to show to the caller. Put causes that may hold internals in Err,
// which is logged and never sent.
type Error struct {
	Kind    Kind
	Message string
	// Param names the offending request field, if there is one.
	Param      string
	RetryAfter time.Duration
	Err        error
}

func (e *Error) Error() string {
	if e.Err != nil {
		return e.Message + ": " + e.Err.Error()
	}
	return e.Message
}

func (e *Error) Unwrap() error { return e.Err }

// New builds an error with a formatted public message.
func New(kind Kind, format string, args ...any) *Error {
	return &Error{Kind: kind, Message: fmt.Sprintf(format, args...)}
}

// Field reports a request field the target cannot serve or that is malformed.
func Field(param, format string, args ...any) *Error {
	return &Error{Kind: InvalidRequest, Param: param, Message: fmt.Sprintf(format, args...)}
}

// Wrap attaches a private cause to a public message.
func Wrap(kind Kind, err error, message string) *Error {
	return &Error{Kind: kind, Message: message, Err: err}
}

// From returns err as *Error. Anything else becomes an opaque internal error.
func From(err error) *Error {
	if e, ok := errors.AsType[*Error](err); ok {
		return e
	}
	return Wrap(Internal, err, "Internal gateway error")
}
