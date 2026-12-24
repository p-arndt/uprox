package gateway

import (
	"bufio"
	"bytes"
	"errors"
	"io"

	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// eventReader splits a stream into events without losing a byte. Package sse
// normalises what it reads, which would not be a passthrough.
type eventReader struct{ r *bufio.Reader }

func newEventReader(r io.Reader) *eventReader {
	return &eventReader{r: bufio.NewReaderSize(r, 32<<10)}
}

// next returns the bytes of one event up to and including its blank line, and
// its data, which is nil for comments. An event cut off by the end of the stream
// is returned as it is; the next call returns io.EOF.
func (e *eventReader) next() (raw, data []byte, err error) {
	lineStart := 0
	for {
		part, err := e.r.ReadSlice('\n')
		if len(raw)+len(part) > sse.MaxEventBytes {
			return nil, nil, sse.ErrEventTooLarge
		}
		raw = append(raw, part...)
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		if err != nil && (!errors.Is(err, io.EOF) || len(raw) == 0) {
			return nil, nil, err
		}
		line := bytes.TrimRight(raw[lineStart:], "\r\n")
		if value, ok := bytes.CutPrefix(line, []byte("data:")); ok {
			if data != nil {
				data = append(data, '\n')
			}
			data = append(data, bytes.TrimPrefix(value, []byte(" "))...)
			if data == nil {
				data = []byte{}
			}
		}
		if len(line) == 0 || err != nil {
			return raw, data, nil //nolint:nilerr // the next call meets the end again and reports it
		}
		lineStart = len(raw)
	}
}
