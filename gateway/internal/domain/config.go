// Package domain holds the entities every other package shares. It imports
// nothing from this module, so dependencies always point inwards.
package domain

import "time"

// ID is a UUID in its canonical text form.
type ID string

// Endpoint is a capability a token can be restricted to.
type Endpoint string

// The endpoints a token can be granted. Generate covers every text format:
// Responses, Messages, Chat Completions and native Gemini.
const (
	EndpointGenerate   Endpoint = "generate"
	EndpointEmbeddings Endpoint = "embeddings"
	EndpointImages     Endpoint = "images"
	EndpointAudio      Endpoint = "audio"
	EndpointFiles      Endpoint = "files"
	EndpointRealtime   Endpoint = "realtime"
	EndpointModels     Endpoint = "models"
)

// Limits are the restrictions one level sets. Nil always means "this level says
// nothing". A non-nil empty allowlist allows nothing.
type Limits struct {
	AllowedConnections []ID
	AllowedModels      []string
	DailyBudget        *USD
	MonthlyBudget      *USD
	RequestsPerMinute  *int
	// CacheTTL of zero switches the response cache off.
	CacheTTL *time.Duration
}

// Team groups projects.
type Team struct {
	ID     ID
	Name   string
	Limits Limits
}

// Project owns tokens.
type Project struct {
	ID     ID
	TeamID ID
	Name   string
	Limits Limits
}

// Token is a machine credential. The secret itself is never loaded.
type Token struct {
	ID          ID
	ProjectID   ID
	Name        string
	Environment string
	// Endpoints is empty when the token may use every endpoint.
	Endpoints []Endpoint
	Limits    Limits
	ExpiresAt *time.Time
}

// Expired reports whether the token is past its expiry at now.
func (t *Token) Expired(now time.Time) bool {
	return t.ExpiresAt != nil && !now.Before(*t.ExpiresAt)
}

// ProviderKind identifies an upstream implementation, e.g. "anthropic".
type ProviderKind string

// The supported upstream kinds.
const (
	ProviderOpenAI    ProviderKind = "openai"
	ProviderAnthropic ProviderKind = "anthropic"
	ProviderGemini    ProviderKind = "gemini"
	ProviderAzure     ProviderKind = "azure"
	ProviderOllama    ProviderKind = "ollama"
	ProviderCustom    ProviderKind = "custom"
)

// Connection is one configured upstream account.
type Connection struct {
	ID       ID
	Slug     string
	Provider ProviderKind
	// BaseURL is empty for providers with a fixed address.
	BaseURL  string
	Priority int
	// NativeResponses marks a custom endpoint that serves /responses itself.
	NativeResponses bool
	// EncryptedKey stays sealed in memory until a request needs it.
	EncryptedKey string
	CreatedAt    time.Time
}

// Alias maps a client-facing model name to ordered targets, each written like a
// model name in a request ("model" or "connection-slug/model").
type Alias struct {
	Name    string
	Targets []string
}

// Price is a rate card in US dollars per million tokens. Nil cache rates fall
// back to multiples of the input rate.
type Price struct {
	Input, Output                 float64
	CacheRead, CacheWrite         *float64
	LongInput, LongOutput         *float64
	LongCacheRead, LongCacheWrite *float64
	// LongMinPromptTokens is the inclusive prompt size of the long card; zero
	// means the platform default.
	LongMinPromptTokens int
	// MaxOutputTokens is zero when unknown.
	MaxOutputTokens int
}

// Snapshot is one consistent, immutable view of the configuration. Readers may
// keep it for a whole request and must never modify it.
type Snapshot struct {
	Organization Limits
	Teams        map[ID]*Team
	Projects     map[ID]*Project
	// TokensByHash is keyed by the lower-case hex sha256 of the secret and holds
	// neither revoked tokens nor tokens of deleted projects or teams.
	TokensByHash map[string]*Token
	// Connections are sorted by priority (highest first), then age (oldest first).
	Connections []*Connection
	Aliases     map[string]Alias
	// Prices are the effective cards keyed by lower-case model prefix.
	Prices   map[string]Price
	LoadedAt time.Time
}
