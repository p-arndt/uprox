package gemini

import (
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func textPart(text string) part { return part{Text: &text} }

// encodePart returns false for parts with nothing to send.
func (b *contentBuilder) encodePart(p llm.Part) (part, bool, error) {
	switch p.Kind {
	case llm.PartText, llm.PartRefusal:
		return textPart(p.Text), p.Text != "", nil
	case llm.PartImage, llm.PartFile:
		if p.Filename != "" {
			b.dropped = append(b.dropped, "filename")
		}
		media, err := mediaPart(p)
		return media, err == nil, err
	default:
		return part{}, false, apierr.Field("input", "Unsupported content part")
	}
}

func mediaPart(p llm.Part) (part, error) {
	mediaType, data := p.MediaType, p.Data
	if rest, ok := strings.CutPrefix(p.URL, "data:"); ok {
		header, payload, found := strings.Cut(rest, ",")
		kind, isBase64 := strings.CutSuffix(header, ";base64")
		if !found || !isBase64 {
			return part{}, apierr.Field("input", "Data URLs must be base64 encoded")
		}
		mediaType, data = kind, payload
	} else if p.URL != "" {
		return part{FileData: &fileData{MimeType: p.MediaType, FileURI: p.URL}}, nil
	}
	if mediaType == "" || data == "" {
		return part{}, apierr.Field("input", "Images and files need a URL or base64 data with a media type")
	}
	return part{InlineData: &inlineData{MimeType: mediaType, Data: data}}, nil
}
