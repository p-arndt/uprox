package responses

import (
	"bytes"
	"encoding/json"
	"maps"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
)

// object is a JSON object consumed key by key, so that whatever is left over is
// a field the canonical form would silently lose.
type object struct {
	path   string
	fields map[string]json.RawMessage
}

func parseObject(raw []byte, path string) (object, error) {
	o := object{path: path}
	if err := json.Unmarshal(raw, &o.fields); err != nil || o.fields == nil {
		return o, apierr.Field(path, "%s must be a JSON object", cmpPath(path))
	}
	return o, nil
}

func cmpPath(path string) string {
	if path == "" {
		return "request body"
	}
	return path
}

func (o object) name(key string) string {
	if o.path == "" {
		return key
	}
	return o.path + "." + key
}

// take removes key and returns its value, or nil when it is absent or null.
func (o object) take(key string) json.RawMessage {
	raw := o.fields[key]
	delete(o.fields, key)
	if isNull(raw) {
		return nil
	}
	return raw
}

func isNull(raw json.RawMessage) bool {
	t := bytes.TrimSpace(raw)
	return len(t) == 0 || string(t) == "null"
}

// decode removes key and unmarshals it into dst, leaving dst alone when the key
// is absent or null.
func (o object) decode(key string, dst any) error {
	raw := o.take(key)
	if raw == nil {
		return nil
	}
	if err := json.Unmarshal(raw, dst); err != nil {
		return apierr.Field(o.name(key), "%s has the wrong type", o.name(key))
	}
	return nil
}

// decodeAll stops at the first key with the wrong type.
func (o object) decodeAll(targets []target) error {
	for _, t := range targets {
		if err := o.decode(t.key, t.dst); err != nil {
			return err
		}
	}
	return nil
}

type target struct {
	key string
	dst any
}

// hint consumes fields that only affect cost or bookkeeping and records them.
func (o object) hint(hints *[]string, keys ...string) {
	for _, key := range keys {
		if o.take(key) != nil && !slices.Contains(*hints, key) {
			*hints = append(*hints, key)
		}
	}
}

func (o object) ignore(keys ...string) {
	for _, key := range keys {
		delete(o.fields, key)
	}
}

// done rejects any remaining non-null field.
func (o object) done() error {
	for _, key := range slices.Sorted(maps.Keys(o.fields)) {
		if !isNull(o.fields[key]) {
			return apierr.Field(o.name(key), "%s is not supported when the request is translated for this model", o.name(key))
		}
	}
	return nil
}
