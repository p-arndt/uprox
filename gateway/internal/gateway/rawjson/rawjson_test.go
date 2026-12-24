package rawjson

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestSetStringKeepsEveryOtherByte(t *testing.T) {
	t.Parallel()
	tests := map[string]struct{ in, want string }{
		"simple":            {`{"model":"a","x":1}`, `{"model":"NEW","x":1}`},
		"odd formatting":    {"{ \n \"x\" : 1.00 ,\"model\"\t:  \"a\" , \"y\":[ ] }\n", "{ \n \"x\" : 1.00 ,\"model\"\t:  \"NEW\" , \"y\":[ ] }\n"},
		"nested model":      {`{"m":{"model":"n"},"a":[{"model":"o"}],"model":"a"}`, `{"m":{"model":"n"},"a":[{"model":"o"}],"model":"NEW"}`},
		"model in a string": {`{"p":"\"model\":\"x\" }","model":"a"}`, `{"p":"\"model\":\"x\" }","model":"NEW"}`},
		"escaped key":       {`{"mod\u0065l":"a"}`, `{"mod\u0065l":"NEW"}`},
		"trailing slashes":  {`{"p":"\\\\","model":"a\\\""}`, `{"p":"\\\\","model":"NEW"}`},
		"missing":           {`{"x":true}`, `{"x":true,"model":"NEW"}`},
		"empty object":      {`{ }`, `{ "model":"NEW"}`},
		"not a string":      {`{"model":{"a":[1,2]},"x":null}`, `{"model":"NEW","x":null}`},
		"big number":        {`{"seed":12345678901234567890,"model":"a"}`, `{"seed":12345678901234567890,"model":"NEW"}`},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o, err := Parse([]byte(tt.in))
			if err != nil {
				t.Fatal(err)
			}
			if got := string(o.SetString("model", "NEW")); got != tt.want {
				t.Errorf("got  %s\nwant %s", got, tt.want)
			}
		})
	}
}

func TestParseRejects(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		in   string
		want error
	}{
		"empty":     {"", ErrInvalid},
		"truncated": {`{"model":"a"`, ErrInvalid},
		"trailing":  {`{"model":"a"}{}`, ErrInvalid},
		"array":     {`[{"model":"a"}]`, ErrNotObject},
		"string":    {`"model"`, ErrNotObject},
	}
	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			if _, err := Parse([]byte(tt.in)); !errors.Is(err, tt.want) {
				t.Errorf("got %v, want %v", err, tt.want)
			}
		})
	}
	for _, in := range []string{`{"model":"a","model":"b"}`, `{"model":"a","mod\u0065l":"b"}`} {
		_, err := Parse([]byte(in))
		if _, ok := errors.AsType[*DuplicateKeyError](err); !ok {
			t.Errorf("%s: got %v, want a duplicate key error", in, err)
		}
	}
}

func TestParseBoundsTheShape(t *testing.T) {
	t.Parallel()
	var members strings.Builder
	for i := range maxMembers + 1 {
		fmt.Fprintf(&members, `"%d":0,`, i)
	}
	for name, tt := range map[string]struct {
		in   string
		want error
	}{
		"members":        {"{" + strings.TrimSuffix(members.String(), ",") + "}", ErrTooMany},
		"nested members": {`{"a":{` + strings.TrimSuffix(members.String(), ",") + "}}", ErrTooMany},
		"values":         {`{"a":[` + strings.Repeat("0,", maxValues+1) + "0]}", ErrTooMany},
		"depth":          {`{"a":` + strings.Repeat("[", maxDepth) + strings.Repeat("]", maxDepth) + "}", ErrTooDeep},
	} {
		if _, err := Parse([]byte(tt.in)); !errors.Is(err, tt.want) {
			t.Errorf("%s: got %v", name, err)
		}
	}
}

func TestMapArrayKeepsWhatIsBetween(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		`[ 1 ,  2,3 ]`: `[ 1,3 ]`, `[2, 1]`: `[1]`, `[1,2]`: `[1]`, `[2]`: `[]`, `[ ]`: `[ ]`,
	} {
		got, err := MapArray([]byte(in), func(e json.RawMessage) ([]byte, error) {
			if string(e) == "2" {
				return nil, nil
			}
			return e, nil
		})
		if err != nil || string(got) != want {
			t.Errorf("%s became %s, %v", in, got, err)
		}
	}
}

func TestNestedPaths(t *testing.T) {
	t.Parallel()
	in := []byte(`{"session":{"audio":{"input":{"transcription":{"model":"a"}}},"type":"x"}}`)
	path := []string{"session", "audio", "input", "transcription", "model"}
	if got, ok := Lookup(in, path...); !ok || got != "a" {
		t.Fatalf("Lookup = %q, %v", got, ok)
	}
	out, err := SetStringAt(in, "b", path...)
	if err != nil {
		t.Fatal(err)
	}
	if want := `{"session":{"audio":{"input":{"transcription":{"model":"b"}}},"type":"x"}}`; string(out) != want {
		t.Errorf("got %s", out)
	}
	if _, err := SetStringAt([]byte(`{"session":5}`), "b", path...); !errors.Is(err, ErrNotObject) {
		t.Errorf("a scalar on the path gave %v", err)
	}
}

func FuzzParse(f *testing.F) {
	for _, seed := range []string{`{}`, `{"model":"a"}`, `{"a":[{"b":"}"}],"model" : 1e5}`, `{"a":"\\"}`, `[1]`, "{\"\xff\":1}"} {
		f.Add([]byte(seed))
	}
	f.Fuzz(func(t *testing.T, in []byte) {
		o, err := Parse(in)
		if err != nil {
			return
		}
		out := o.SetString("model", "NEW")
		if !json.Valid(out) {
			t.Fatalf("edit broke the document: %q -> %q", in, out)
		}
		again, err := Parse(out)
		if err != nil {
			t.Fatal(err)
		}
		if v, ok := again.String("model"); !ok || v != "NEW" {
			t.Fatalf("model = %q in %q", v, out)
		}
	})
}
