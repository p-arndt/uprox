package chat

import (
	"encoding/json"
	"fmt"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// decodeContent reads content given as a string or an array of parts.
func decodeContent(raw json.RawMessage, path string, hints *[]string) ([]llm.Part, error) {
	if raw == nil {
		return nil, nil
	}
	var text string
	if json.Unmarshal(raw, &text) == nil {
		if text == "" {
			return nil, nil
		}
		return []llm.Part{{Kind: llm.PartText, Text: text}}, nil
	}
	var list []json.RawMessage
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil, apierr.Field(path, "%s must be a string or an array of parts", path)
	}
	parts := make([]llm.Part, 0, len(list))
	for i, item := range list {
		o, err := parseObject(item, fmt.Sprintf("%s[%d]", path, i))
		if err != nil {
			return nil, err
		}
		part, err := decodePart(o, hints)
		if err != nil {
			return nil, err
		}
		o.hint(hints, "cache_control", "prompt_cache_breakpoint")
		if err := o.done(); err != nil {
			return nil, err
		}
		parts = append(parts, part)
	}
	return parts, nil
}

func decodePart(o object, hints *[]string) (llm.Part, error) {
	var kind string
	if err := o.decode("type", &kind); err != nil {
		return llm.Part{}, err
	}
	switch kind {
	case "text":
		p := llm.Part{Kind: llm.PartText}
		return p, o.decode("text", &p.Text)
	case "refusal":
		p := llm.Part{Kind: llm.PartRefusal}
		return p, o.decode("refusal", &p.Text)
	case "image_url":
		return decodeImagePart(o, hints)
	case "file":
		return decodeFilePart(o)
	}
	return llm.Part{}, apierr.Field(o.name("type"), "unsupported content part type")
}

func decodeImagePart(o object, hints *[]string) (llm.Part, error) {
	img, err := parseObject(o.take("image_url"), o.name("image_url"))
	if err != nil {
		return llm.Part{}, err
	}
	var url, detail string
	if err := img.decodeAll([]target{{"url", &url}, {"detail", &detail}}); err != nil {
		return llm.Part{}, err
	}
	if url == "" {
		return llm.Part{}, apierr.Field(img.name("url"), "url is required")
	}
	if detail != "" && detail != "auto" {
		*hints = append(*hints, "detail")
	}
	return mediaPart(llm.PartImage, url), img.done()
}

func decodeFilePart(o object) (llm.Part, error) {
	f, err := parseObject(o.take("file"), o.name("file"))
	if err != nil {
		return llm.Part{}, err
	}
	var data, filename string
	if err := f.decodeAll([]target{{"file_data", &data}, {"filename", &filename}}); err != nil {
		return llm.Part{}, err
	}
	if f.take("file_id") != nil {
		return llm.Part{}, apierr.Field(f.name("file_id"), "uploaded files only work with the provider that stores them")
	}
	if data == "" {
		return llm.Part{}, apierr.Field(f.name("file_data"), "file_data is required")
	}
	return filePart(data, filename), f.done()
}
