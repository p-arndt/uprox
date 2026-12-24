package sse

import (
	"errors"
	"io"
	"strings"
	"testing"
)

func TestReader(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name, in string
		want     []Event
	}{
		{"named", "event: a\ndata: 1\n\n", []Event{{"a", []byte("1")}}},
		{"crlf and no space", "data:1\r\n\r\n", []Event{{"", []byte("1")}}},
		{"multi-line data", "data: a\ndata: b\n\n", []Event{{"", []byte("a\nb")}}},
		{"empty first data line", "data:\ndata: b\n\n", []Event{{"", []byte("\nb")}}},
		{"comments and dataless events are skipped", ": ping\n\nevent: x\n\ndata: 1\n\n", []Event{{"", []byte("1")}}},
		{"unterminated last event", "data: 1\n\ndata: 2", []Event{{"", []byte("1")}, {"", []byte("2")}}},
		{"line longer than the read buffer", "data: " + strings.Repeat("x", 100_000) + "\n\n", []Event{{"", []byte(strings.Repeat("x", 100_000))}}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			r := NewReader(strings.NewReader(tt.in))
			for i, want := range tt.want {
				got, err := r.Next()
				if err != nil || got.Name != want.Name || string(got.Data) != string(want.Data) {
					t.Fatalf("event %d = %q, %v; want %q", i, got, err, want)
				}
			}
			if ev, err := r.Next(); !errors.Is(err, io.EOF) {
				t.Fatalf("after the last event: %q, %v; want EOF", ev, err)
			}
		})
	}
}

func TestReaderBoundsEventSize(t *testing.T) {
	t.Parallel()
	endless := io.MultiReader(strings.NewReader("data: "), neverEnding('x'))
	if _, err := NewReader(endless).Next(); !errors.Is(err, ErrEventTooLarge) {
		t.Fatalf("err = %v, want ErrEventTooLarge", err)
	}
}

type neverEnding byte

func (b neverEnding) Read(p []byte) (int, error) {
	for i := range p {
		p[i] = byte(b)
	}
	return len(p), nil
}

func FuzzRoundTrip(f *testing.F) {
	f.Add("message", "a\nb")
	f.Fuzz(func(t *testing.T, name, data string) {
		if strings.ContainsAny(name, "\r\n") || strings.Contains(data, "\r") || strings.HasPrefix(name, " ") {
			t.Skip()
		}
		got, err := NewReader(strings.NewReader(string(Append(nil, Event{name, []byte(data)})))).Next()
		if err != nil || got.Name != name || string(got.Data) != data {
			t.Fatalf("got %q, %v", got, err)
		}
	})
}
