package gateway

import (
	"mime"
	"mime/multipart"
	"net/textproto"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
)

// describePart reads the headers of a part strictly and builds new ones from
// what it understood. A lenient parser at the provider could otherwise find a
// second model field in a part that looked harmless here.
func describePart(part *multipart.Part) (formPart, error) {
	refuse := func(reason string) (formPart, error) {
		return formPart{}, apierr.New(apierr.InvalidRequest, "The form has a part %s", reason)
	}
	dispositions := part.Header["Content-Disposition"]
	if len(dispositions) != 1 {
		return refuse("without exactly one Content-Disposition")
	}
	kind, params, err := mime.ParseMediaType(dispositions[0])
	if err != nil || kind != "form-data" {
		return refuse("whose Content-Disposition is not valid form-data")
	}
	name, filename := params["name"], params["filename"]
	if name == "" || hasControl(name) || hasControl(filename) {
		return refuse("without a valid name")
	}
	if name != "model" && strings.EqualFold(baseName(name), "model") {
		return refuse("whose name can be mistaken for \"model\"")
	}
	if !plainEncoding(part.Header["Content-Transfer-Encoding"]) {
		return refuse("with a Content-Transfer-Encoding")
	}
	p := formPart{name: name, isFile: filename != "", header: make(textproto.MIMEHeader)}
	p.header.Set("Content-Disposition", `form-data; name="`+quoteParam(name)+`"`)
	if p.isFile {
		p.header.Set("Content-Disposition", multipart.FileContentDisposition(name, filename))
	}
	switch types := part.Header["Content-Type"]; len(types) {
	case 0:
	case 1:
		media, params, err := mime.ParseMediaType(types[0])
		rebuilt := mime.FormatMediaType(media, params)
		if err != nil || rebuilt == "" {
			return refuse("whose Content-Type is not valid")
		}
		p.header.Set("Content-Type", rebuilt)
	default:
		return refuse("with several Content-Types")
	}
	return p, nil
}

// baseName is the field that frameworks see behind spellings such as "model[]".
func baseName(name string) string {
	name, _, _ = strings.Cut(strings.TrimSpace(name), "[")
	return strings.TrimSpace(name)
}

func hasControl(s string) bool {
	return strings.ContainsFunc(s, func(r rune) bool { return r < ' ' || r == 0x7f })
}

// plainEncoding accepts the encodings that leave the content as it is.
func plainEncoding(values []string) bool {
	for _, v := range values {
		switch strings.ToLower(strings.TrimSpace(v)) {
		case "", "7bit", "8bit", "binary":
		default:
			return false
		}
	}
	return true
}

func quoteParam(s string) string {
	return strings.NewReplacer("\\", "\\\\", `"`, "\\\"").Replace(s)
}
