// Package provider describes how each upstream kind is addressed and
// authenticated.
package provider

import (
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/domain"
)

// Definition is what is fixed about an upstream kind.
type Definition struct {
	Kind  domain.ProviderKind
	Label string
	// BaseURL is empty when every connection configures its own.
	BaseURL string
	// ModelPrefixes are the lower-case model name prefixes the kind claims.
	ModelPrefixes []string
	// Endpoints are the capabilities the upstream implements.
	Endpoints []domain.Endpoint
	// AcceptsAnyModel marks kinds whose model names are chosen by the operator.
	AcceptsAnyModel bool
	RequiresBaseURL bool
	// OptionalKey marks kinds that work without a credential.
	OptionalKey bool
}

// Supports reports whether the kind implements the endpoint.
func (d Definition) Supports(ep domain.Endpoint) bool { return slices.Contains(d.Endpoints, ep) }

func openAIPrefixes() []string {
	return []string{"gpt-", "o1", "o3", "o4", "chatgpt", "text-embedding-", "dall-e", "whisper"}
}

func allEndpoints() []domain.Endpoint {
	return []domain.Endpoint{
		domain.EndpointGenerate, domain.EndpointEmbeddings, domain.EndpointImages,
		domain.EndpointAudio, domain.EndpointRealtime, domain.EndpointModels,
	}
}

func basicEndpoints() []domain.Endpoint {
	return []domain.Endpoint{domain.EndpointGenerate, domain.EndpointEmbeddings, domain.EndpointModels}
}

// Lookup returns the definition of a kind. The result is the caller's own copy.
func Lookup(kind domain.ProviderKind) (Definition, bool) {
	d := Definition{Kind: kind}
	switch kind {
	case domain.ProviderOpenAI:
		d.Label, d.BaseURL = "OpenAI", "https://api.openai.com/v1"
		d.ModelPrefixes = openAIPrefixes()
		d.Endpoints = append(allEndpoints(), domain.EndpointFiles)
	case domain.ProviderAnthropic:
		d.Label, d.BaseURL = "Anthropic", "https://api.anthropic.com/v1"
		d.ModelPrefixes = []string{"claude-"}
		d.Endpoints = []domain.Endpoint{domain.EndpointGenerate, domain.EndpointModels}
	case domain.ProviderGemini:
		d.Label, d.BaseURL = "Google Gemini", "https://generativelanguage.googleapis.com/v1beta"
		d.ModelPrefixes = []string{"gemini-", "gemma-"}
		d.Endpoints = basicEndpoints()
	case domain.ProviderAzure:
		d.Label, d.RequiresBaseURL, d.AcceptsAnyModel = "Azure OpenAI", true, true
		d.ModelPrefixes = openAIPrefixes()
		d.Endpoints = allEndpoints()
	case domain.ProviderOllama:
		d.Label, d.RequiresBaseURL, d.AcceptsAnyModel = "Ollama", true, true
		d.OptionalKey = true
		d.Endpoints = basicEndpoints()
	case domain.ProviderCustom:
		d.Label, d.RequiresBaseURL, d.AcceptsAnyModel = "Custom (OpenAI-compatible)", true, true
		d.Endpoints = allEndpoints()
	default:
		return Definition{}, false
	}
	return d, true
}
