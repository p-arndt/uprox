package stopseq

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

// script is a decoder that returns one prepared batch per event.
type script struct {
	batches  [][]llm.Event
	decodeAt int // batch that fails, counted from 1
	closeErr error
}

func (s *script) Decode(sse.Event) ([]llm.Event, error) {
	if s.decodeAt == 1 {
		return nil, errors.New("broken")
	}
	s.decodeAt--
	b := s.batches[0]
	s.batches = s.batches[1:]
	return b, nil
}

func (s *script) Close() ([]llm.Event, error) { return nil, s.closeErr }

func run(t *testing.T, inner *script, sequences ...string) ([]llm.Event, error) {
	t.Helper()
	d := NewDecoder(inner, sequences)
	var out []llm.Event
	for len(inner.batches) > 0 {
		got, err := d.Decode(sse.Event{})
		out = append(out, got...)
		if err != nil {
			return out, err
		}
	}
	got, err := d.Close()
	return append(out, got...), err
}

func textStream(chunks ...string) *script {
	s := &script{batches: [][]llm.Event{{llm.Start{ID: "x"}, llm.BlockStart{Kind: llm.BlockText}}}}
	for _, c := range chunks {
		s.batches = append(s.batches, []llm.Event{llm.Delta{Text: c}})
	}
	s.batches = append(s.batches, []llm.Event{
		llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall, CallID: "c", Name: "n"}, llm.Delta{Text: "{}"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool, Usage: llm.Usage{Output: 9}},
	})
	return s
}

func textOf(events []llm.Event) (text string, finish llm.Finish, tools int) {
	kind := llm.BlockText
	for _, ev := range events {
		switch v := ev.(type) {
		case llm.BlockStart:
			kind = v.Kind
			if kind == llm.BlockToolCall {
				tools++
			}
		case llm.Delta:
			if kind == llm.BlockText {
				text += v.Text
			}
		case llm.Finish:
			finish = v
		case llm.Start, llm.BlockEnd, llm.StreamError:
		}
	}
	return text, finish, tools
}

func TestDecoderCutsAcrossDeltas(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		chunks    []string
		sequences []string
		text, hit string
	}{
		"one delta":      {[]string{"ab STOP cd"}, []string{"STOP"}, "ab ", "STOP"},
		"split":          {[]string{"ab S", "T", "OP cd"}, []string{"STOP"}, "ab ", "STOP"},
		"at the start":   {[]string{"<", "/x>more"}, []string{"</x>"}, "", "</x>"},
		"first finished": {[]string{"xab", "c"}, []string{"abc", "b"}, "xa", "b"},
		"longer wins":    {[]string{"1\n\n2"}, []string{"\n", "1\n"}, "", "1\n"},
		"multibyte":      {[]string{"aé", "→b"}, []string{"é→"}, "a", "é→"},
		"false alarm":    {[]string{"ST", "AR ST"}, []string{"STOP"}, "STAR ST", ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			events, err := run(t, textStream(tc.chunks...), tc.sequences...)
			if err != nil {
				t.Fatal(err)
			}
			text, finish, tools := textOf(events)
			want := llm.Finish{Stop: llm.StopSequence, Sequence: tc.hit, Usage: llm.Usage{Output: 9}}
			wantTools := 0
			if tc.hit == "" {
				want.Stop, wantTools = llm.StopTool, 1
			}
			if text != tc.text || finish != want || tools != wantTools {
				t.Errorf("text %q finish %+v tools %d, events %#v", text, finish, tools, events)
			}
		})
	}
}

func TestDecoderHoldsBackOnlyAPossiblePrefix(t *testing.T) {
	t.Parallel()
	d := NewDecoder(textStream("hello ST"), []string{"STOP"})
	_, _ = d.Decode(sse.Event{})
	got, _ := d.Decode(sse.Event{})
	if !reflect.DeepEqual(got, []llm.Event{llm.Delta{Text: "hello "}}) {
		t.Errorf("events = %#v", got)
	}
}

func TestDecoderIgnoresReasoningAndToolArguments(t *testing.T) {
	t.Parallel()
	batch := []llm.Event{
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: "STOP"}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockToolCall}, llm.Delta{Text: "STOP"}, llm.BlockEnd{},
		llm.Finish{Stop: llm.StopTool},
	}
	got, err := run(t, &script{batches: [][]llm.Event{batch}}, "STOP")
	if err != nil || !reflect.DeepEqual(got, batch) {
		t.Errorf("events = %#v, %v", got, err)
	}
}

func TestDecoderFailures(t *testing.T) {
	t.Parallel()
	cut := errors.New("cut off")
	open := []llm.Event{llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "a S"}}

	got, err := run(t, &script{batches: [][]llm.Event{open}, closeErr: cut}, "STOP")
	if text, _, _ := textOf(got); !errors.Is(err, cut) || text != "a S" {
		t.Errorf("truncated: %q, %v", text, err)
	}

	hit := []llm.Event{llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: "a STOP"}}
	for name, inner := range map[string]*script{
		"close":        {batches: [][]llm.Event{hit}, closeErr: cut},
		"stream error": {batches: [][]llm.Event{hit, {llm.StreamError{Message: "x"}}}},
		"decode":       {batches: [][]llm.Event{hit, {}}, decodeAt: 2},
	} {
		if name == "decode" {
			d := NewDecoder(inner, []string{"STOP"})
			_, _ = d.Decode(sse.Event{})
			got, err = d.Decode(sse.Event{})
		} else {
			got, err = run(t, inner, "STOP")
		}
		if _, finish, _ := textOf(got); err != nil || finish.Stop != llm.StopSequence {
			t.Errorf("%s: %#v, %v", name, got, err)
		}
	}
}

func TestApply(t *testing.T) {
	t.Parallel()
	text := func(s string) llm.Part { return llm.Part{Kind: llm.PartText, Text: s} }
	reasoning := &llm.Reasoning{Text: "STOP"}
	resp := &llm.Response{Stop: llm.StopTool, Output: []llm.Item{
		reasoning,
		&llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{text("one "), text("two STOP three"), text("four")}},
		&llm.ToolCall{ID: "c"},
	}}
	Apply(resp, []string{"", "STOP"})
	want := &llm.Response{Stop: llm.StopSequence, Sequence: "STOP", Output: []llm.Item{
		reasoning,
		&llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{text("one "), text("two ")}},
	}}
	if !reflect.DeepEqual(resp, want) {
		t.Errorf("resp = %#v", resp)
	}
}

type upstream struct {
	llm.UpstreamCodec
	local bool
}

func (u upstream) LocalStop() bool { return u.local }

func TestNeeded(t *testing.T) {
	t.Parallel()
	req := &llm.Request{Stop: []string{"x"}}
	if !Needed(upstream{local: true}, req) || Needed(upstream{}, req) ||
		Needed(upstream{local: true}, &llm.Request{Stop: []string{""}}) {
		t.Error("Needed is wrong")
	}
}

// Chunking must not change what the client reads.
func FuzzDecoderMatchesApply(f *testing.F) {
	f.Add("hello STOP world", "STOP", "lo", 3)
	f.Add("aaab", "aab", "ab", 1)
	f.Fuzz(func(t *testing.T, text, a, b string, size int) {
		size = max(1, min(size, 16))
		var chunks []string
		for rest := text; rest != ""; {
			n := min(size, len(rest))
			chunks, rest = append(chunks, rest[:n]), rest[n:]
		}
		events, err := run(t, textStream(chunks...), a, b)
		if err != nil {
			t.Fatal(err)
		}
		got, finish, _ := textOf(events)
		resp := &llm.Response{Output: []llm.Item{&llm.Message{Parts: []llm.Part{{Kind: llm.PartText, Text: text}}}}}
		Apply(resp, []string{a, b})
		var want strings.Builder
		for _, item := range resp.Output {
			for _, p := range item.(*llm.Message).Parts {
				want.WriteString(p.Text)
			}
		}
		if got != want.String() || finish.Sequence != resp.Sequence {
			t.Errorf("stream %q %q, whole %q %q", got, finish.Sequence, want.String(), resp.Sequence)
		}
	})
}
