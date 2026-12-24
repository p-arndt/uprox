package gateway

import (
	"bytes"
	"encoding/json"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// wrappedPrefix starts every reasoning blob that uprox wrapped for a client.
const wrappedPrefix = "uprox1."

// withoutForeignState removes the reasoning that another provider signed, which
// this one would reject. Nothing else changes, because the request is otherwise
// native already: cache markers and unknown fields must survive.
func withoutForeignState(doc *rawjson.Object, format llm.Format) (*rawjson.Object, error) {
	if !bytes.Contains(doc.Raw(), []byte(`"`+wrappedPrefix)) {
		return doc, nil
	}
	list, clean := "", cleanItem
	switch format {
	case llm.FormatResponses:
		list = "input"
	case llm.FormatMessages:
		list, clean = "messages", cleanMessage
	case llm.FormatChat, llm.FormatGemini:
		return doc, nil // neither has a field for such state
	}
	raw, ok := doc.Get(list)
	if !ok || raw[0] != '[' {
		return doc, nil
	}
	changed, err := rawjson.MapArray(raw, func(item json.RawMessage) ([]byte, error) {
		if item[0] != '{' || !bytes.Contains(item, []byte(`"`+wrappedPrefix)) {
			return item, nil
		}
		return clean(item)
	})
	if err != nil {
		return nil, malformedAt(list, err)
	}
	return parseObject(doc.Set(list, changed))
}

// cleanItem handles one item of a Responses input.
func cleanItem(item json.RawMessage) ([]byte, error) {
	return cleanBlock(item, llm.FormatResponses, "encrypted_content", "reasoning")
}

func cleanMessage(message json.RawMessage) ([]byte, error) {
	doc, err := rawjson.Parse(message)
	if err != nil {
		return nil, err
	}
	content, ok := doc.Get("content")
	if !ok || content[0] != '[' {
		return message, nil
	}
	kept := 0
	changed, err := rawjson.MapArray(content, func(block json.RawMessage) ([]byte, error) {
		out, err := []byte(block), error(nil)
		if block[0] == '{' {
			if out, err = cleanBlock(block, llm.FormatMessages, "signature", "thinking"); err == nil && out != nil {
				out, err = cleanBlock(out, llm.FormatMessages, "data", "redacted_thinking")
			}
		}
		if out != nil {
			kept++
		}
		return out, err
	})
	if err != nil {
		return nil, err
	}
	if kept == 0 {
		return nil, nil // an empty message is an error at the provider
	}
	return doc.Set("content", changed), nil
}

// cleanBlock drops a reasoning block with foreign state and unwraps state that
// is this provider's own. Blocks of other types only quote such text.
func cleanBlock(block json.RawMessage, format llm.Format, field, kind string) ([]byte, error) {
	doc, err := rawjson.Parse(block)
	if err != nil {
		return nil, err
	}
	state, _ := doc.String(field)
	if t, _ := doc.String("type"); t != kind || !strings.HasPrefix(state, wrappedPrefix) {
		return block, nil
	}
	own, ok := llm.UnwrapBlob(state, format).For(format)
	if !ok || strings.HasPrefix(own, wrappedPrefix) {
		return nil, nil
	}
	return doc.SetString(field, own), nil
}
