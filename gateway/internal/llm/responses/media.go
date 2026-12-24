package responses

import (
	"mime"
	"path/filepath"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// mediaPart splits a base64 data URL into its media type and data. Any other
// string stays a URL.
func mediaPart(kind llm.PartKind, url string) llm.Part {
	if rest, ok := strings.CutPrefix(url, "data:"); ok {
		if mediaType, data, ok := strings.Cut(rest, ";base64,"); ok {
			return llm.Part{Kind: kind, MediaType: mediaType, Data: data}
		}
	}
	return llm.Part{Kind: kind, URL: url}
}

// filePart reads file_data, which is a data URL or bare base64.
func filePart(data, filename string) llm.Part {
	p := mediaPart(llm.PartFile, data)
	if p.Data == "" {
		mediaType := mime.TypeByExtension(filepath.Ext(filename))
		if mediaType == "" {
			mediaType = "application/octet-stream"
		}
		p = llm.Part{Kind: llm.PartFile, MediaType: mediaType, Data: data}
	}
	p.Filename = filename
	return p
}

// defaultNames stand in for a missing file name, which OpenAI requires with
// file data.
var defaultNames = map[string]string{
	"application/pdf":  "document.pdf",
	"application/json": "document.json",
	"text/plain":       "document.txt",
	"text/markdown":    "document.md",
	"text/csv":         "document.csv",
	"text/html":        "document.html",
}

func fileName(p llm.Part) string {
	if p.Filename != "" {
		return p.Filename
	}
	if name, ok := defaultNames[p.MediaType]; ok {
		return name
	}
	return "document.pdf"
}

func dataURL(p llm.Part) string {
	if p.URL != "" {
		return p.URL
	}
	return "data:" + p.MediaType + ";base64," + p.Data
}
