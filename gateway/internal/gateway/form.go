package gateway

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime"
	"mime/multipart"
	"net/textproto"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

const (
	// maxBufferedForm bounds what is held in memory while looking for the model
	// field, and what can be kept for a second attempt.
	maxBufferedForm = 32 << 20
	maxModelField   = 1 << 10
	// maxTextField bounds the fields that are not files. They are inspected
	// before they are sent on.
	maxTextField = 1 << 20
	maxFormParts = 1000
)

func isForm(contentType string) bool {
	media, params, err := mime.ParseMediaType(contentType)
	return err == nil && media == "multipart/form-data" && params["boundary"] != ""
}

func errNotForm() error {
	return apierr.New(apierr.InvalidRequest, "The request body must be multipart/form-data")
}

// EditImage serves /v1/images/edits.
func (s *Service) EditImage(ctx context.Context, req *Request) (*Reply, error) {
	return s.serveForm(ctx, req, "/images/edits")
}

// Transcribe serves /v1/audio/transcriptions.
func (s *Service) Transcribe(ctx context.Context, req *Request) (*Reply, error) {
	return s.serveForm(ctx, req, "/audio/transcriptions")
}

// serveForm forwards a multipart request with its model field rewritten.
func (s *Service) serveForm(ctx context.Context, req *Request, path string) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		f, err := readForm(c.Upload, c.Header.Get("Content-Type"))
		if err != nil {
			return nil, err
		}
		targets, err := s.resolve(c, f.model)
		if err != nil {
			return nil, err
		}
		if len(targets) > 1 {
			if err := f.buffer(); err != nil {
				return nil, err
			}
		}
		return s.route(ctx, c, targets, func(t routing.Target) (*plan, error) {
			if f.consumed {
				return nil, errCannotReplay
			}
			url, err := endpointURL(t, path)
			if err != nil {
				return nil, err
			}
			w := newPartWriter()
			return &plan{
				url: url, contentType: w.mw.FormDataContentType(), promptBytes: f.textBytes,
				media:      c.Endpoint == domain.EndpointImages,
				open:       func() (io.Reader, int64) { return f.encode(w, t.Model) },
				references: f.references,
			}, nil
		})
	})
}

// form is a multipart body that has been read far enough to know its model.
// What follows stays in the client's connection until it is sent on.
type form struct {
	model     string
	parts     []formPart
	buffered  int
	textBytes int // size of the fields that are not files
	rest      *multipart.Reader
	consumed  bool // rest was handed out and cannot be sent again
}

type formPart struct {
	header textproto.MIMEHeader
	name   string
	data   []byte
	isFile bool
	// tail is the unread remainder of a part that is too large to buffer.
	tail io.Reader
}

func readForm(body io.Reader, contentType string) (*form, error) {
	if body == nil || !isForm(contentType) {
		return nil, errNotForm()
	}
	_, params, err := mime.ParseMediaType(contentType)
	if err != nil {
		return nil, errNotForm()
	}
	f := &form{rest: multipart.NewReader(body, params["boundary"])}
	for f.model == "" {
		if err := f.readPart(); err != nil {
			return nil, err
		}
		if f.rest == nil {
			return nil, apierr.Field("model", "Missing required field: model")
		}
		if f.truncated() {
			return nil, apierr.Field("model", "Send the model field before large files")
		}
	}
	return f, nil
}

// truncated reports whether the last part is only partly in memory. The parts
// after it cannot be reached before it has been sent.
func (f *form) truncated() bool { return len(f.parts) > 0 && f.parts[len(f.parts)-1].tail != nil }

// buffer reads the remaining parts into memory, as far as the limit allows.
func (f *form) buffer() error {
	for f.rest != nil && !f.truncated() {
		if err := f.readPart(); err != nil {
			return err
		}
	}
	return nil
}

// readPart buffers the next part. rest is nil once there are no more.
func (f *form) readPart() error {
	if len(f.parts) >= maxFormParts {
		return apierr.New(apierr.InvalidRequest, "The form has too many fields")
	}
	part, err := f.rest.NextRawPart()
	if errors.Is(err, io.EOF) {
		f.rest = nil
		return nil
	}
	if err != nil {
		return uploadError(err)
	}
	p, err := describePart(part)
	if err != nil {
		return err
	}
	room := maxBufferedForm - f.buffered
	switch {
	case p.name == "model":
		room = min(room, maxModelField)
	case !p.isFile:
		room = min(room, maxTextField)
	}
	if p.data, err = io.ReadAll(io.LimitReader(part, int64(room)+1)); err != nil {
		return uploadError(err)
	}
	if len(p.data) > room {
		if !p.isFile && p.name != "model" {
			return errLargeField(p.name)
		}
		p.tail = part
	}
	f.buffered += len(p.data)
	if !p.isFile {
		f.textBytes += len(p.data)
	}
	f.parts = append(f.parts, p)
	if p.name != "model" {
		return nil
	}
	return f.setModel(p)
}

func (f *form) setModel(p formPart) error {
	switch {
	case f.model != "":
		return errDuplicateModel()
	case len(p.data) == 0 || p.tail != nil:
		return apierr.Field("model", "Invalid model name")
	}
	f.model = string(p.data)
	return nil
}

func errLargeField(name string) error {
	return apierr.New(apierr.InvalidRequest, "The form field %.100q is too large", name)
}

// references returns the provider files named by the fields in memory. Fields
// that follow are checked by restReader.
func (f *form) references() ([]string, error) {
	var out []string
	for _, p := range f.parts {
		if !p.isFile {
			out = append(out, fieldReferences(p.name, p.data)...)
		}
	}
	return out, nil
}

// fieldReferences covers both spellings of a nested value: image[file_id]=x and
// image={"file_id":"x"}.
func fieldReferences(name string, value []byte) []string {
	if strings.Contains(name, "file_id") {
		return []string{string(value)}
	}
	// Anything but JSON is plain text, such as a prompt.
	ids, err := fileReferences(value)
	if err != nil {
		return nil
	}
	return ids
}

func errDuplicateModel() error {
	return apierr.Field("model", "The form has the field \"model\" twice")
}

// encode writes the form with another model name. The size is -1 unless all of
// it is in memory.
func (f *form) encode(w *partWriter, model string) (io.Reader, int64) {
	var pieces []io.Reader
	size := int64(0)
	add := func(b []byte) {
		pieces = append(pieces, bytes.NewReader(b))
		size += int64(len(b))
	}
	for _, p := range f.parts {
		add(w.header(p.header))
		if p.name == "model" {
			add([]byte(model))
			continue
		}
		add(p.data)
		if p.tail != nil {
			pieces = append(pieces, p.tail)
		}
	}
	if f.rest == nil {
		add(w.close())
		return io.MultiReader(pieces...), size
	}
	f.consumed = true
	return io.MultiReader(append(pieces, &restReader{parts: f.rest, w: w})...), -1
}

// partWriter produces the bytes between the contents of the parts.
type partWriter struct {
	buf bytes.Buffer
	mw  *multipart.Writer
}

func newPartWriter() *partWriter {
	w := &partWriter{}
	w.mw = multipart.NewWriter(&w.buf)
	return w
}

func (w *partWriter) take() []byte {
	out := bytes.Clone(w.buf.Bytes())
	w.buf.Reset()
	return out
}

func (w *partWriter) header(h textproto.MIMEHeader) []byte {
	_, _ = w.mw.CreatePart(h) // writes to memory
	return w.take()
}

func (w *partWriter) close() []byte {
	_ = w.mw.Close() // writes to memory
	return w.take()
}

// restReader re-encodes the parts that are still in the client's connection.
type restReader struct {
	parts   *multipart.Reader
	w       *partWriter
	current io.Reader
	done    bool
}

func (r *restReader) Read(p []byte) (int, error) {
	for {
		if r.current != nil {
			n, err := r.current.Read(p)
			if errors.Is(err, io.EOF) {
				r.current, err = nil, nil
			}
			if n > 0 || err != nil {
				return n, err
			}
			continue
		}
		if r.done {
			return 0, io.EOF
		}
		if err := r.next(); err != nil {
			return 0, err
		}
	}
}

func (r *restReader) next() error {
	part, err := r.parts.NextRawPart()
	if errors.Is(err, io.EOF) {
		r.done = true
		r.current = bytes.NewReader(r.w.close())
		return nil
	}
	if err != nil {
		return uploadError(err)
	}
	p, err := describePart(part)
	if err != nil {
		return err
	}
	if p.name == "model" {
		// Two models would be checked by one and served by the other.
		return errDuplicateModel()
	}
	var content io.Reader = part
	if !p.isFile {
		value, err := io.ReadAll(io.LimitReader(part, maxTextField+1))
		if err != nil {
			return uploadError(err)
		}
		if len(value) > maxTextField {
			return errLargeField(p.name)
		}
		if len(fieldReferences(p.name, value)) > 0 {
			// The request is already on its way, too late for a lookup.
			return apierr.Field("file_id", "Send file ids before the model field")
		}
		content = bytes.NewReader(value)
	}
	r.current = io.MultiReader(bytes.NewReader(r.w.header(p.header)), content)
	return nil
}
