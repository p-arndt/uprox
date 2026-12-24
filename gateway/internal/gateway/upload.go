package gateway

import (
	"errors"
	"io"
	"net/http"
	"sync"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
)

// upload remembers why reading the client's body failed. The transport would
// report it like a provider that cannot be reached.
type upload struct {
	r   io.Reader
	mu  sync.Mutex // the transport reads on its own goroutine
	err error
}

func (u *upload) Read(p []byte) (int, error) {
	n, err := u.r.Read(p)
	if err != nil && !errors.Is(err, io.EOF) {
		u.mu.Lock()
		u.err = err
		u.mu.Unlock()
	}
	return n, err
}

func (u *upload) failure() error {
	if u == nil {
		return nil
	}
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.err == nil {
		return nil
	}
	return uploadError(u.err)
}

func uploadError(err error) error {
	if e, ok := errors.AsType[*apierr.Error](err); ok {
		return e
	}
	if e, ok := errors.AsType[*http.MaxBytesError](err); ok {
		return apierr.New(apierr.TooLarge, "The request body is larger than %d bytes", e.Limit)
	}
	return apierr.Wrap(apierr.InvalidRequest, err, "The request body could not be read")
}
