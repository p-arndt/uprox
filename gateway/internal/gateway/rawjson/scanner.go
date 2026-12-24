package rawjson

import (
	"bytes"
	"encoding/json"
	"unicode/utf8"
)

// scanner walks a document that json.Valid accepted. Every read is still bounds
// checked, so a wrong assumption ends in ErrInvalid and not in a panic.
type scanner struct {
	raw []byte
	pos int
}

// peek skips whitespace and returns the next byte, or 0 at the end.
func (s *scanner) peek() byte {
	for s.pos < len(s.raw) {
		switch c := s.raw[s.pos]; c {
		case ' ', '\t', '\r', '\n':
			s.pos++
		default:
			return c
		}
	}
	return 0
}

func (s *scanner) member() (member, error) {
	start := s.pos
	if !s.skipString() {
		return member{}, ErrInvalid
	}
	key, ok := decodeKey(s.raw[start:s.pos])
	if !ok {
		return member{}, ErrInvalid
	}
	if s.peek() != ':' {
		return member{}, ErrInvalid
	}
	s.pos++
	s.peek()
	valueStart := s.pos
	if !s.skipValue() {
		return member{}, ErrInvalid
	}
	return member{key: key, start: valueStart, end: s.pos}, nil
}

// decodeKey reads a quoted key. Decoding catches spellings that hide letters
// behind escapes; plain keys do not need it.
func decodeKey(quoted []byte) (string, bool) {
	if len(quoted) >= 2 && !bytes.ContainsRune(quoted, '\\') && utf8.Valid(quoted) {
		return string(quoted[1 : len(quoted)-1]), true
	}
	var key string
	if json.Unmarshal(quoted, &key) != nil {
		return "", false
	}
	return key, true
}

func (s *scanner) skipString() bool {
	for s.pos++; s.pos < len(s.raw); s.pos++ {
		switch s.raw[s.pos] {
		case '\\':
			s.pos++
		case '"':
			s.pos++
			return true
		}
	}
	return false
}

func (s *scanner) skipValue() bool {
	depth := 0
	start := s.pos
	for s.pos < len(s.raw) {
		switch s.raw[s.pos] {
		case '"':
			if !s.skipString() {
				return false
			}
			if depth == 0 {
				return true
			}
			continue
		case '{', '[':
			depth++
		case '}', ']':
			if depth == 0 {
				return s.pos > start
			}
			depth--
			if depth == 0 {
				s.pos++
				return true
			}
		case ',', ' ', '\t', '\r', '\n':
			if depth == 0 {
				return s.pos > start
			}
		}
		s.pos++
	}
	return false
}
