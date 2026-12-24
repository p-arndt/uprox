package rawjson

import "encoding/json"

// Elements returns the raw elements of an array.
func Elements(raw []byte) ([]json.RawMessage, error) {
	spans, err := elements(raw)
	if err != nil {
		return nil, err
	}
	out := make([]json.RawMessage, len(spans))
	for i, e := range spans {
		out[i] = raw[e.start:e.end:e.end]
	}
	return out, nil
}

// MapArray returns the array with fn applied to every element. A nil result
// removes the element. Everything between the elements stays as it is.
func MapArray(raw []byte, fn func(json.RawMessage) ([]byte, error)) ([]byte, error) {
	spans, err := elements(raw)
	if err != nil || len(spans) == 0 {
		return raw, err
	}
	out := append(make([]byte, 0, len(raw)), raw[:spans[0].start]...)
	kept := 0
	for i, e := range spans {
		changed, err := fn(raw[e.start:e.end:e.end])
		if err != nil {
			return nil, err
		}
		if changed == nil {
			continue
		}
		if kept > 0 {
			out = append(out, raw[spans[i-1].end:e.start]...)
		}
		out = append(out, changed...)
		kept++
	}
	return append(out, raw[spans[len(spans)-1].end:]...), nil
}

type span struct{ start, end int }

func elements(raw []byte) ([]span, error) {
	if err := check(raw); err != nil {
		return nil, err
	}
	s := scanner{raw: raw}
	if s.peek() != '[' {
		return nil, ErrNotArray
	}
	s.pos++
	var out []span
	for {
		switch s.peek() {
		case ',':
			s.pos++
		case ']':
			return out, nil
		case 0:
			return nil, ErrInvalid
		default:
			start := s.pos
			if !s.skipValue() {
				return nil, ErrInvalid
			}
			out = append(out, span{start, s.pos})
		}
	}
}
