package responses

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
	for i, element := range list {
		o, err := parseObject(element, fmt.Sprintf("%s[%d]", path, i))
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
	case "input_text":
		p := llm.Part{Kind: llm.PartText}
		return p, o.decode("text", &p.Text)
	case "output_text":
		o.ignore("logprobs")
		var annotations []json.RawMessage
		if err := o.decode("annotations", &annotations); err != nil {
			return llm.Part{}, err
		}
		if len(annotations) > 0 {
			*hints = append(*hints, "annotations")
		}
		p := llm.Part{Kind: llm.PartText}
		return p, o.decode("text", &p.Text)
	case "refusal":
		p := llm.Part{Kind: llm.PartRefusal}
		return p, o.decode("refusal", &p.Text)
	case "input_image":
		return decodeImagePart(o, hints)
	case "input_file":
		return decodeFilePart(o, hints)
	}
	return llm.Part{}, apierr.Field(o.name("type"), "unsupported content part type")
}

func errUploaded(param string) error {
	return apierr.Field(param, "uploaded files only work with the provider that stores them")
}

func decodeImagePart(o object, hints *[]string) (llm.Part, error) {
	if o.take("file_id") != nil {
		return llm.Part{}, errUploaded(o.name("file_id"))
	}
	var url, detail string
	if err := o.decodeAll([]target{{"image_url", &url}, {"detail", &detail}}); err != nil {
		return llm.Part{}, err
	}
	if url == "" {
		return llm.Part{}, apierr.Field(o.name("image_url"), "image_url is required")
	}
	if detail != "" && detail != "auto" {
		*hints = append(*hints, "detail")
	}
	return mediaPart(llm.PartImage, url), nil
}

func decodeFilePart(o object, hints *[]string) (llm.Part, error) {
	if o.take("file_id") != nil {
		return llm.Part{}, errUploaded(o.name("file_id"))
	}
	var data, url, filename, detail string
	if err := o.decodeAll([]target{{"file_data", &data}, {"file_url", &url}, {"filename", &filename}, {"detail", &detail}}); err != nil {
		return llm.Part{}, err
	}
	if detail != "" && detail != "auto" {
		*hints = append(*hints, "detail")
	}
	switch {
	case data != "":
		return filePart(data, filename), nil
	case url != "":
		return llm.Part{Kind: llm.PartFile, URL: url, Filename: filename}, nil
	}
	return llm.Part{}, apierr.Field(o.name("file_data"), "file_data or file_url is required")
}
