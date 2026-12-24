package provider

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const anthropicVersion = "2023-06-01"

var (
	errUnknownKind = errors.New("unknown provider kind")
	// errBaseURL never echoes the address, which may hold a credential.
	errBaseURL = errors.New("base URL must be an absolute http(s) URL without user info, query or fragment")
)

// BaseURL returns the address requests to the connection start with, without a
// trailing slash.
func BaseURL(c *domain.Connection) (string, error) {
	d, ok := Lookup(c.Provider)
	if !ok {
		return "", fmt.Errorf("%w: %q", errUnknownKind, c.Provider)
	}
	if !d.RequiresBaseURL {
		return d.BaseURL, nil
	}
	base := strings.TrimRight(strings.TrimSpace(c.BaseURL), "/")
	u, err := url.Parse(base)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
		u.User != nil || u.ForceQuery || u.RawQuery != "" || strings.Contains(base, "#") {
		return "", errBaseURL
	}
	switch {
	case c.Provider == domain.ProviderAzure && !strings.HasSuffix(base, "/openai/v1"):
		base += "/openai/v1"
	case c.Provider == domain.ProviderOllama && !strings.HasSuffix(base, "/v1"):
		base += "/v1"
	}
	return base, nil
}

// NativeFormats lists the generation formats the connection speaks itself, the
// preferred translation target first. It is nil for an unknown kind.
func NativeFormats(c *domain.Connection) []llm.Format {
	switch c.Provider {
	case domain.ProviderOpenAI, domain.ProviderAzure:
		return []llm.Format{llm.FormatResponses, llm.FormatChat}
	case domain.ProviderAnthropic:
		return []llm.Format{llm.FormatMessages}
	case domain.ProviderGemini:
		return []llm.Format{llm.FormatGemini}
	case domain.ProviderOllama, domain.ProviderCustom:
		if c.NativeResponses {
			return []llm.Format{llm.FormatResponses, llm.FormatChat}
		}
		return []llm.Format{llm.FormatChat}
	}
	return nil
}

// GenerationURL returns where to send a generation request in a native format.
// model and stream matter only for Gemini, which puts both in the address.
func GenerationURL(c *domain.Connection, format llm.Format, model string, stream bool) (string, error) {
	base, err := BaseURL(c)
	if err != nil {
		return "", err
	}
	if !slices.Contains(NativeFormats(c), format) {
		return "", fmt.Errorf("provider %q does not speak %q", c.Provider, format)
	}
	switch format {
	case llm.FormatResponses:
		return base + "/responses", nil
	case llm.FormatChat:
		return base + "/chat/completions", nil
	case llm.FormatMessages:
		return base + "/messages", nil
	case llm.FormatGemini:
	}
	// dot segments survive escaping and would leave the models path
	if model == "" || model == "." || model == ".." {
		return "", errors.New("invalid model name")
	}
	action := ":generateContent"
	if stream {
		action = ":streamGenerateContent?alt=sse"
	}
	return base + "/models/" + url.PathEscape(model) + action, nil
}

// SetAuth replaces every credential header in h with the connection's own, so a
// client's token can never reach a provider. An empty key sets no credential.
func SetAuth(h http.Header, c *domain.Connection, key string) {
	for _, name := range []string{"Authorization", "X-Api-Key", "Api-Key", "X-Goog-Api-Key"} {
		h.Del(name)
	}
	if c.Provider == domain.ProviderAnthropic && h.Get("Anthropic-Version") == "" {
		h.Set("Anthropic-Version", anthropicVersion)
	}
	if key == "" {
		return
	}
	switch c.Provider {
	case domain.ProviderAnthropic:
		h.Set("X-Api-Key", key)
	case domain.ProviderAzure:
		h.Set("Api-Key", key)
	case domain.ProviderGemini:
		h.Set("X-Goog-Api-Key", key)
	case domain.ProviderOllama:
		// the key is "user:password", as a reverse proxy in front of Ollama expects
		h.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(key)))
	case domain.ProviderOpenAI, domain.ProviderCustom:
		h.Set("Authorization", "Bearer "+key)
	}
}

// ModelsRequest builds the call that lists the connection's models.
func ModelsRequest(ctx context.Context, c *domain.Connection, key string) (*http.Request, error) {
	base, err := BaseURL(c)
	if err != nil {
		return nil, err
	}
	target := base + "/models"
	// both page their lists, with defaults far below a full catalog
	switch c.Provider {
	case domain.ProviderGemini:
		target += "?pageSize=1000"
	case domain.ProviderAnthropic:
		target += "?limit=1000"
	case domain.ProviderOpenAI, domain.ProviderAzure, domain.ProviderOllama, domain.ProviderCustom:
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, fmt.Errorf("build models request: %w", err)
	}
	SetAuth(req.Header, c, key)
	return req, nil
}
