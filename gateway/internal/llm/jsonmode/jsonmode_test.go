package jsonmode

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func TestStripper(t *testing.T) {
	t.Parallel()
	const f = "```"
	for in, want := range map[string]string{
		"":                                     "",
		`{"a":1}`:                              `{"a":1}`,
		" \n{\"a\":1}\n":                       " \n{\"a\":1}\n",
		f + "json\n{\n\"a\":1}\n" + f:          "{\n\"a\":1}",
		"\n" + f + "\n{\"a\":1}\n" + f + "\n":  `{"a":1}`,
		f + "json\n{\"a\":1}\n" + f + "\nDone": `{"a":1}`,
		f + "json\n{\"a\":\"" + f + "\"}\n":    "{\"a\":\"" + f + "\"}\n",
		f + `json {"a":1}` + f + "\n":          f + `json {"a":1}` + f + "\n",
		f + "json":                             f + "json",
		"I cannot do that.":                    "I cannot do that.",
	} {
		// However the stream is cut into pieces, the result is the same.
		for size := 1; size <= len(in)+1; size++ {
			var s stripper
			got := ""
			for rest := in; rest != ""; {
				n := min(size, len(rest))
				got += s.write(rest[:n])
				rest = rest[n:]
			}
			if got += s.rest(); got != want {
				t.Errorf("%q in pieces of %d: got %q, want %q", in, size, got, want)
			}
		}
	}
}

func TestOnlyTextIsCleaned(t *testing.T) {
	t.Parallel()
	const fencedText = "```json\n{}\n```"
	d := &decoder{}
	var got string
	for _, ev := range d.filter([]llm.Event{
		llm.BlockStart{Kind: llm.BlockReasoning}, llm.Delta{Text: fencedText}, llm.BlockEnd{},
		llm.BlockStart{Kind: llm.BlockText}, llm.Delta{Text: fencedText}, llm.BlockEnd{},
	}) {
		if v, ok := ev.(llm.Delta); ok {
			got += v.Text + "|"
		}
	}
	if want := fencedText + "|{}|"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
