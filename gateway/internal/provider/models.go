package provider

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// ParseModels reads the names out of a model listing. A body without the list is
// an error, so a wrong answer is not mistaken for an empty catalog. The caller
// bounds the size of body.
func ParseModels(kind domain.ProviderKind, body []byte) ([]string, error) {
	if _, ok := Lookup(kind); !ok {
		return nil, fmt.Errorf("%w: %q", errUnknownKind, kind)
	}
	field := "data"
	if kind == domain.ProviderGemini {
		field = "models"
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, fmt.Errorf("decode model list: %w", err)
	}
	raw, ok := doc[field]
	if !ok {
		return nil, errors.New("model list is missing its entries")
	}
	// Ollama answers null when nothing is installed, which decodes to no entries
	var entries []struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	if err := json.Unmarshal(raw, &entries); err != nil {
		return nil, fmt.Errorf("decode model list: %w", err)
	}
	names := make([]string, 0, len(entries))
	seen := make(map[string]bool, len(entries))
	for _, e := range entries {
		name := e.ID
		if kind == domain.ProviderGemini {
			name = strings.TrimPrefix(e.Name, "models/")
		}
		if name != "" && !seen[name] {
			seen[name] = true
			names = append(names, name)
		}
	}
	return names, nil
}
