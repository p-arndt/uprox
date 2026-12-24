package rawjson

import "encoding/json"

// Limits on the shape of a document. A few bytes per value can cost a hundred
// times as much memory once decoded, so the size of the body alone does not
// bound the work. The largest honest requests are arrays of token numbers.
const (
	maxDepth   = 200
	maxMembers = 10_000
	maxValues  = 1_000_000
)

// check accepts valid JSON of a sane shape. It allocates nothing that grows with
// the document.
func check(raw []byte) error {
	// The shape comes first, because json.Valid itself keeps a stack.
	if err := checkShape(raw); err != nil {
		return err
	}
	if !json.Valid(raw) {
		return ErrInvalid
	}
	return nil
}

// checkShape counts colons and commas outside strings. For invalid JSON the
// result means nothing, but the scan stays within bounds.
func checkShape(raw []byte) error {
	var members [maxDepth + 1]int
	depth, values := 0, 0
	s := scanner{raw: raw}
	for s.pos < len(raw) {
		switch raw[s.pos] {
		case '"':
			if !s.skipString() {
				return ErrInvalid
			}
			continue
		case '{', '[':
			if depth++; depth > maxDepth {
				return ErrTooDeep
			}
			members[depth] = 0
		case '}', ']':
			if depth--; depth < 0 {
				return ErrInvalid
			}
		case ':':
			if members[depth]++; members[depth] > maxMembers {
				return ErrTooMany
			}
		case ',':
			if values++; values > maxValues {
				return ErrTooMany
			}
		}
		s.pos++
	}
	return nil
}
