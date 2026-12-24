// Package rawjson edits single members of a JSON object without touching any
// other byte, so provider fields this gateway does not know survive unchanged.
package rawjson

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

// Errors for documents that cannot be edited safely.
var (
	ErrInvalid   = errors.New("not valid JSON")
	ErrNotObject = errors.New("not a JSON object")
	ErrNotArray  = errors.New("not a JSON array")
	ErrNotString = errors.New("not a JSON string")
	ErrTooMany   = errors.New("too many JSON values")
	ErrTooDeep   = errors.New("JSON nested too deeply")
)

// DuplicateKeyError reports a repeated member. Parsers disagree on which one
// counts, so a repeated "model" could pass the checks here and mean something
// else at the provider.
type DuplicateKeyError struct{ Key string }

func (e *DuplicateKeyError) Error() string { return fmt.Sprintf("duplicate key %q", e.Key) }

type member struct {
	key        string
	start, end int // the value's span in raw
}

// Object is a parsed view of one JSON object. It shares memory with its source.
type Object struct {
	raw     []byte
	members []member
	closing int // index of the closing brace
}

// FoldedKeyError reports a key that differs from an expected one only in case.
// Some parsers ignore case, so to them it is the expected key.
type FoldedKeyError struct{ Key, Expected string }

func (e *FoldedKeyError) Error() string {
	return fmt.Sprintf("key %q resembles %q", e.Key, e.Expected)
}

// scanDuplicates is the number of members up to which comparing each with each
// is cheaper than a map.
const scanDuplicates = 24

// Parse indexes the members of the object in raw.
func Parse(raw []byte) (*Object, error) {
	if err := check(raw); err != nil {
		return nil, err
	}
	s := scanner{raw: raw}
	if s.peek() != '{' {
		return nil, ErrNotObject
	}
	s.pos++
	o := &Object{raw: raw}
	var seen map[string]struct{}
	for {
		switch s.peek() {
		case '"':
		case ',':
			s.pos++
			continue
		case '}':
			o.closing = s.pos
			return o, nil
		default:
			return nil, ErrInvalid
		}
		m, err := s.member()
		if err != nil {
			return nil, err
		}
		if seen == nil && len(o.members) == scanDuplicates {
			seen = make(map[string]struct{}, 2*scanDuplicates)
			for _, known := range o.members {
				seen[known.key] = struct{}{}
			}
		}
		if o.repeats(m.key, seen) {
			return nil, &DuplicateKeyError{Key: m.key}
		}
		if seen != nil {
			seen[m.key] = struct{}{}
		}
		o.members = append(o.members, m)
	}
}

func (o *Object) repeats(key string, seen map[string]struct{}) bool {
	if seen != nil {
		_, dup := seen[key]
		return dup
	}
	return slices.ContainsFunc(o.members, func(m member) bool { return m.key == key })
}

// CheckFold returns a *FoldedKeyError when a member differs from one of the
// expected keys only in case.
func (o *Object) CheckFold(expected ...string) error {
	for _, m := range o.members {
		for _, want := range expected {
			if m.key != want && strings.EqualFold(m.key, want) {
				return &FoldedKeyError{Key: m.key, Expected: want}
			}
		}
	}
	return nil
}

// Each calls fn for every member in order and stops at the first error.
func (o *Object) Each(fn func(key string, value json.RawMessage) error) error {
	for _, m := range o.members {
		if err := fn(m.key, o.raw[m.start:m.end:m.end]); err != nil {
			return err
		}
	}
	return nil
}

// Raw returns the document the object was parsed from.
func (o *Object) Raw() []byte { return o.raw }

// Get returns the raw value of a member.
func (o *Object) Get(key string) (json.RawMessage, bool) {
	for _, m := range o.members {
		if m.key == key {
			return o.raw[m.start:m.end:m.end], true
		}
	}
	return nil, false
}

// String returns a member that holds a string.
func (o *Object) String(key string) (string, bool) {
	raw, ok := o.Get(key)
	if !ok || len(raw) == 0 || raw[0] != '"' {
		return "", false
	}
	var v string
	if json.Unmarshal(raw, &v) != nil {
		return "", false
	}
	return v, true
}

// Bool reports whether a member is the literal true.
func (o *Object) Bool(key string) bool {
	raw, ok := o.Get(key)
	return ok && string(raw) == "true"
}

// Has reports whether a member is present and not null.
func (o *Object) Has(key string) bool {
	raw, ok := o.Get(key)
	return ok && string(raw) != "null"
}

// Set returns a copy of the document with one member's value replaced, or
// appended when the member is missing. value must be valid JSON.
func (o *Object) Set(key string, value []byte) []byte {
	for _, m := range o.members {
		if m.key == key {
			return slices.Concat(o.raw[:m.start], value, o.raw[m.end:])
		}
	}
	name, _ := json.Marshal(key) // cannot fail for a string
	separator := ""
	if len(o.members) > 0 {
		separator = ","
	}
	return slices.Concat(o.raw[:o.closing], []byte(separator), name, []byte(":"), value, o.raw[o.closing:])
}

// SetString is Set with a string value.
func (o *Object) SetString(key, value string) []byte {
	encoded, _ := json.Marshal(value) // cannot fail for a string
	return o.Set(key, encoded)
}

// Lookup returns the string at a path of nested objects, or false when there is
// none for whatever reason. Use Find when the reason matters.
func Lookup(raw []byte, path ...string) (string, bool) {
	v, ok, err := Find(raw, path...)
	return v, ok && err == nil
}

// Find returns the string at a path of nested objects. A missing or null member
// is not found; anything else that keeps the string from being read is an error,
// because another parser may still see a value there.
func Find(raw []byte, path ...string) (value string, found bool, err error) {
	for i, key := range path {
		o, err := Parse(raw)
		if err != nil {
			return "", false, err
		}
		if err := o.CheckFold(key); err != nil {
			return "", false, err
		}
		if !o.Has(key) {
			return "", false, nil
		}
		if i == len(path)-1 {
			v, ok := o.String(key)
			if !ok {
				return "", false, ErrNotString
			}
			return v, true, nil
		}
		raw, _ = o.Get(key)
	}
	return "", false, nil
}

// SetStringAt replaces the string at a path of nested objects. Missing objects
// on the way are created.
func SetStringAt(raw []byte, value string, path ...string) ([]byte, error) {
	if len(path) == 0 {
		return nil, errors.New("empty path")
	}
	o, err := Parse(raw)
	if err != nil {
		return nil, err
	}
	if len(path) == 1 {
		return o.SetString(path[0], value), nil
	}
	child, ok := o.Get(path[0])
	if !ok {
		child = []byte("{}")
	}
	changed, err := SetStringAt(child, value, path[1:]...)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path[0], err)
	}
	return o.Set(path[0], changed), nil
}
