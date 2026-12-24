package httpapi

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
)

const (
	// defaultReadPause and writePause bound how long a client may stall. The
	// server has no overall timeouts, because uploads and streams take as long as
	// they take.
	defaultReadPause = 30 * time.Second
	writePause       = 60 * time.Second
	writeChunk       = 256 << 10
	// readProgress is what must arrive within a pause to earn another one, so
	// that single bytes do not hold a connection forever.
	readProgress = 4 << 10
	// discardPause is how long the server waits for a body that nobody wants. It
	// has to read some of it, or the client may never see the answer.
	discardPause = 5 * time.Second

	// maxFileBytes is the largest upload the OpenAI Files API takes. It is
	// streamed and never held in memory.
	maxFileBytes = 512 << 20
)

// pacedReader ends a body that makes no progress. Only the time spent waiting for
// the client counts: a slow provider also slows down how fast an upload is read.
type pacedReader struct {
	r        io.Reader
	rc       *http.ResponseController
	pause    time.Duration
	waited   time.Duration
	received int
}

func (p *pacedReader) Read(b []byte) (int, error) {
	started := time.Now()
	// Deadlines are best effort: a test recorder does not support them.
	_ = p.rc.SetReadDeadline(started.Add(p.pause - p.waited))
	n, err := p.r.Read(b)
	p.waited += time.Since(started)
	if p.received += n; p.received >= readProgress {
		p.waited, p.received = 0, 0
	}
	if errors.Is(err, io.EOF) {
		// The server keeps reading in the background to notice a disconnect. A
		// deadline left behind would look like one.
		_ = p.rc.SetReadDeadline(time.Time{})
	}
	return n, err
}

// trackedBody knows whether the whole body has been read.
type trackedBody struct {
	io.ReadCloser
	ended atomic.Bool // the transport reads uploads on its own goroutine
}

func (b *trackedBody) Read(p []byte) (int, error) {
	n, err := b.ReadCloser.Read(p)
	if errors.Is(err, io.EOF) {
		b.ended.Store(true)
	}
	return n, err
}

func (p *Public) bodyReader(w http.ResponseWriter, r *http.Request, limit int64) (io.Reader, error) {
	if enc := r.Header.Get("Content-Encoding"); enc != "" && !strings.EqualFold(enc, "identity") {
		return nil, apierr.New(apierr.InvalidRequest, "Compressed request bodies are not supported")
	}
	if r.ContentLength > limit {
		return nil, tooLarge(limit)
	}
	return &pacedReader{
		r: http.MaxBytesReader(w, r.Body, limit), rc: http.NewResponseController(w), pause: p.opts.ReadPause,
	}, nil
}

func tooLarge(limit int64) error {
	return apierr.New(apierr.TooLarge, "The request body is larger than %d bytes", limit)
}

func (p *Public) readJSON(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	reader, err := p.bodyReader(w, r, p.opts.MaxJSONBytes)
	if err != nil {
		return nil, err
	}
	body, err := io.ReadAll(reader)
	if e, ok := errors.AsType[*http.MaxBytesError](err); ok {
		return nil, tooLarge(e.Limit)
	}
	if err != nil {
		return nil, apierr.Wrap(apierr.InvalidRequest, err, "The request body could not be read")
	}
	return body, nil
}

// pacedWriter gives every chunk its own deadline. It implements
// gateway.StreamWriter.
type pacedWriter struct {
	w  http.ResponseWriter
	rc *http.ResponseController
}

func newPacedWriter(w http.ResponseWriter) *pacedWriter {
	return &pacedWriter{w: w, rc: http.NewResponseController(w)}
}

func (p *pacedWriter) extend() { _ = p.rc.SetWriteDeadline(time.Now().Add(writePause)) }

func (p *pacedWriter) Write(b []byte) (int, error) {
	written := 0
	for written < len(b) {
		p.extend()
		n, err := p.w.Write(b[written:min(written+writeChunk, len(b))])
		written += n
		if err != nil {
			return written, err
		}
	}
	return written, nil
}

func (p *pacedWriter) Flush() error {
	p.extend()
	return p.rc.Flush()
}
