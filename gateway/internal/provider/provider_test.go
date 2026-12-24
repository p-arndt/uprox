package provider_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/provider"
)

func conn(kind domain.ProviderKind, base string) *domain.Connection {
	return &domain.Connection{Provider: kind, BaseURL: base}
}

func TestBaseURL(t *testing.T) {
	t.Parallel()
	tests := []struct {
		kind     domain.ProviderKind
		in, want string
	}{
		{domain.ProviderOpenAI, "http://ignored", "https://api.openai.com/v1"},
		{domain.ProviderAzure, "https://r.openai.azure.com/", "https://r.openai.azure.com/openai/v1"},
		{domain.ProviderAzure, "https://r.openai.azure.com/openai/v1", "https://r.openai.azure.com/openai/v1"},
		{domain.ProviderOllama, "http://localhost:11434", "http://localhost:11434/v1"},
		{domain.ProviderCustom, " https://x.test/api/ ", "https://x.test/api"},
		{domain.ProviderCustom, "", ""},
		{domain.ProviderCustom, "ftp://x.test", ""},
		{domain.ProviderCustom, "x.test/v1", ""},
		{domain.ProviderCustom, "https://u:p@x.test", ""},
		{domain.ProviderCustom, "https://x.test?a=1", ""},
		{domain.ProviderCustom, "https://x.test?", ""},
		{domain.ProviderCustom, "https://x.test#f", ""},
		{domain.ProviderCustom, "https://:80", ""},
		{"nope", "https://x.test", ""},
	}
	for _, tt := range tests {
		got, err := provider.BaseURL(conn(tt.kind, tt.in))
		if got != tt.want || (err != nil) != (tt.want == "") {
			t.Errorf("BaseURL(%s, %q) = %q, %v", tt.kind, tt.in, got, err)
		}
	}
}

func TestGenerationURL(t *testing.T) {
	t.Parallel()
	gemini := conn(domain.ProviderGemini, "")
	const root = "https://generativelanguage.googleapis.com/v1beta/models/"
	for _, tt := range []struct {
		c      *domain.Connection
		format llm.Format
		model  string
		stream bool
		want   string
	}{
		{conn(domain.ProviderOpenAI, ""), llm.FormatResponses, "m", true, "https://api.openai.com/v1/responses"},
		{conn(domain.ProviderOpenAI, ""), llm.FormatChat, "m", false, "https://api.openai.com/v1/chat/completions"},
		{conn(domain.ProviderAnthropic, ""), llm.FormatMessages, "m", false, "https://api.anthropic.com/v1/messages"},
		{gemini, llm.FormatGemini, "g", false, root + "g:generateContent"},
		{gemini, llm.FormatGemini, "a/../b?x", true, root + "a%2F..%2Fb%3Fx:streamGenerateContent?alt=sse"},
		{gemini, llm.FormatGemini, "..", false, ""},
		{gemini, llm.FormatChat, "g", false, ""},
		{conn(domain.ProviderCustom, "https://x.test"), llm.FormatResponses, "m", false, ""},
	} {
		got, err := provider.GenerationURL(tt.c, tt.format, tt.model, tt.stream)
		if got != tt.want || (err != nil) != (tt.want == "") {
			t.Errorf("GenerationURL(%s, %s, %q) = %q, %v", tt.c.Provider, tt.format, tt.model, got, err)
		}
	}
}

func TestSetAuth(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		kind              domain.ProviderKind
		key, header, want string
	}{
		{domain.ProviderOpenAI, "k", "Authorization", "Bearer k"},
		{domain.ProviderAnthropic, "k", "X-Api-Key", "k"},
		{domain.ProviderAzure, "k", "Api-Key", "k"},
		{domain.ProviderGemini, "k", "X-Goog-Api-Key", "k"},
		{domain.ProviderOllama, "u:p", "Authorization", "Basic dTpw"},
		{domain.ProviderOllama, "", "Authorization", ""},
	} {
		h := http.Header{}
		h.Set("Authorization", "Bearer client-token")
		h.Set("X-Api-Key", "client-token")
		provider.SetAuth(h, conn(tt.kind, ""), tt.key)
		if got := h.Get(tt.header); got != tt.want {
			t.Errorf("%s: %s = %q", tt.kind, tt.header, got)
		}
		for name := range h {
			if h.Get(name) == "Bearer client-token" || h.Get(name) == "client-token" {
				t.Errorf("%s: client credential left in %s", tt.kind, name)
			}
		}
	}
	h := http.Header{}
	h.Set("Anthropic-Version", "2099-01-01")
	provider.SetAuth(h, conn(domain.ProviderAnthropic, ""), "k")
	if h.Get("Anthropic-Version") != "2099-01-01" {
		t.Error("client's version overwritten")
	}
}

func TestNativeFormats(t *testing.T) {
	t.Parallel()
	c := conn(domain.ProviderCustom, "")
	if !slices.Equal(provider.NativeFormats(c), []llm.Format{llm.FormatChat}) {
		t.Error("custom must default to chat")
	}
	c.NativeResponses = true
	if !slices.Equal(provider.NativeFormats(c), []llm.Format{llm.FormatResponses, llm.FormatChat}) {
		t.Error("marked custom must prefer responses")
	}
}

func TestModelsRequest(t *testing.T) {
	t.Parallel()
	req, err := provider.ModelsRequest(context.Background(), conn(domain.ProviderGemini, ""), "k")
	if err != nil {
		t.Fatal(err)
	}
	if req.URL.RawQuery != "pageSize=1000" || req.Header.Get("X-Goog-Api-Key") != "k" {
		t.Errorf("request = %s", req.URL)
	}
}

func TestParseModels(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		kind domain.ProviderKind
		body string
		want []string
		ok   bool
	}{
		{domain.ProviderOpenAI, `{"data":[{"id":"a"},{"id":"a"},{"id":""},{"id":"b"}]}`, []string{"a", "b"}, true},
		{domain.ProviderGemini, `{"models":[{"name":"models/gemini-x"}]}`, []string{"gemini-x"}, true},
		{domain.ProviderOllama, `{"data":null}`, []string{}, true},
		{domain.ProviderOpenAI, `{"error":{}}`, nil, false},
		{domain.ProviderOpenAI, `[]`, nil, false},
		{domain.ProviderOpenAI, `{"data":"x"}`, nil, false},
	} {
		got, err := provider.ParseModels(tt.kind, []byte(tt.body))
		if (err == nil) != tt.ok || !slices.Equal(got, tt.want) {
			t.Errorf("ParseModels(%s) = %v, %v", tt.body, got, err)
		}
	}
}

func FuzzParseModels(f *testing.F) {
	f.Add(`{"data":[{"id":"a"}]}`, false)
	f.Add(`{"models":[{"name":"models/x"}]}`, true)
	f.Add(`{"data":null}`, false)
	f.Fuzz(func(t *testing.T, body string, gemini bool) {
		kind := domain.ProviderOpenAI
		if gemini {
			kind = domain.ProviderGemini
		}
		names, err := provider.ParseModels(kind, []byte(body))
		if err != nil && names != nil {
			t.Error("names returned with an error")
		}
		if slices.Contains(names, "") {
			t.Error("empty name")
		}
	})
}
