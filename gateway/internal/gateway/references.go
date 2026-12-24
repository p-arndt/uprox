package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// checkReferences refuses a request that names files of another project. The
// provider would read them, because it sees one account.
func (s *Service) checkReferences(ctx context.Context, c *call, t routing.Target, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	refused := func(id string) error {
		return apierr.Field("file_id", "File %.100q was not uploaded by this project to connection %s", id, t.Connection.Slug)
	}
	for _, id := range ids {
		if !validFileID(id) {
			return refused(id)
		}
	}
	owned, err := s.owned(ctx, c, t, ids)
	if err != nil {
		return err
	}
	for _, id := range ids {
		if !owned[id] {
			return refused(id)
		}
	}
	return nil
}

// fileReferences finds the file ids in a JSON body, wherever they stand: message
// parts, masks, tool outputs and tool resources.
func fileReferences(body []byte) ([]string, error) {
	// Most bodies name no file and need no second walk. An escape can hide the
	// letters of a key.
	if !bytes.Contains(body, []byte("file_id")) && !bytes.Contains(body, []byte(`\`+"u")) {
		return nil, nil
	}
	w := fileWalker{dec: json.NewDecoder(bytes.NewReader(body))}
	w.dec.UseNumber()
	if err := w.value("", 0, false); err != nil {
		return nil, apierr.Wrap(apierr.InvalidRequest, err, "The request body must be valid JSON")
	}
	slices.Sort(w.ids)
	return slices.Compact(w.ids), nil
}

func isFileKey(key string) bool {
	return strings.HasSuffix(key, "file_id") || strings.HasSuffix(key, "file_ids")
}

// harmless names the places where an id is only text to the provider: the
// client's own labels, and the citations in earlier answers, which a client sends
// back as part of the conversation.
func harmless(key string, depth int) bool {
	return key == "annotations" || key == "metadata" && depth == 1
}

// fileWalker reads tokens instead of a decoded document, so that a repeated key
// cannot hide the value that the provider ends up using.
type fileWalker struct {
	dec *json.Decoder
	ids []string
}

// value reads one value. Elements of an array count under the array's key.
func (w *fileWalker) value(key string, depth int, skip bool) error {
	token, err := w.dec.Token()
	if err != nil {
		return err
	}
	switch token := token.(type) {
	case string:
		if !skip && isFileKey(key) {
			w.ids = append(w.ids, token)
		}
	case json.Delim:
		for w.dec.More() {
			child, childDepth := key, depth
			if token == '{' {
				name, err := w.dec.Token()
				if err != nil {
					return err
				}
				var ok bool
				if child, ok = name.(string); !ok {
					return errors.New("object key is not a string")
				}
				childDepth++
			}
			if err := w.value(child, childDepth, skip || harmless(child, childDepth)); err != nil {
				return err
			}
		}
		_, err = w.dec.Token() // the closing bracket
	}
	return err
}
