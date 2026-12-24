package routing_test

import (
	"slices"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

type catalog map[domain.ID][]string

func (c catalog) Models(id domain.ID) ([]string, bool) {
	m, ok := c[id]
	return m, ok
}

func conn(id string, kind domain.ProviderKind) *domain.Connection {
	return &domain.Connection{ID: domain.ID(id), Slug: id, Provider: kind}
}

func TestResolve(t *testing.T) {
	t.Parallel()
	snap := &domain.Snapshot{
		Connections: []*domain.Connection{
			conn("az", domain.ProviderAzure),
			conn("oa", domain.ProviderOpenAI),
			conn("an", domain.ProviderAnthropic),
			conn("cu", domain.ProviderCustom),
			conn("ol", domain.ProviderOllama),
		},
		Aliases: map[string]domain.Alias{
			"smart":  {Name: "smart", Targets: []string{"claude-x", "missing", "oa/gpt-6"}},
			"gpt-6":  {Name: "gpt-6", Targets: []string{"gpt-6"}},
			"nested": {Name: "nested", Targets: []string{"smart"}},
		},
	}
	cat := catalog{"cu": {"meta-llama/llama-4"}, "ol": {"qwen"}, "az": {}}
	const gen, emb, files = domain.EndpointGenerate, domain.EndpointEmbeddings, domain.EndpointFiles
	tests := []struct {
		name, model string
		endpoint    domain.Endpoint
		deny        []domain.ID
		want        []string
		kind        apierr.Kind
	}{
		{"prefix follows snapshot order", "gpt-7", gen, nil, []string{"az:gpt-7"}, 0},
		{"next allowed", "gpt-7", gen, []domain.ID{"az"}, []string{"oa:gpt-7"}, 0},
		{"only disallowed", "claude-x", gen, []domain.ID{"an"}, nil, apierr.PermissionDenied},
		{"slug", "oa/whatever", gen, nil, []string{"oa:whatever"}, 0},
		{"slug disallowed", "oa/gpt-7", gen, []domain.ID{"oa"}, nil, apierr.PermissionDenied},
		{"slug without endpoint", "an/claude-x", emb, nil, nil, apierr.NotFound},
		{"unknown slug is part of the name", "meta-llama/llama-4", gen, nil, []string{"cu:meta-llama/llama-4"}, 0},
		{"azure deployment", "my-deploy", gen, nil, []string{"az:my-deploy"}, 0},
		{"known catalogs lack it", "my-deploy", gen, []domain.ID{"az"}, nil, apierr.PermissionDenied},
		{"endpoint excludes prefix owner", "claude-x", files, nil, nil, apierr.NotFound},
		{"alias keeps order and skips", "smart", gen, []domain.ID{"az", "ol", "cu"}, []string{"an:claude-x", "oa:gpt-6"}, 0},
		{"alias all disallowed", "smart", gen, []domain.ID{"az", "an", "oa", "cu", "ol"}, nil, apierr.PermissionDenied},
		{"alias wins over prefix", "gpt-6", gen, nil, []string{"az:gpt-6"}, 0},
		{"alias does not nest", "nested", gen, []domain.ID{"az"}, nil, apierr.PermissionDenied},
		{"empty", "", gen, nil, nil, apierr.InvalidRequest},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			targets, err := routing.Resolve(snap, cat, routing.Query{
				Model: tt.model, Endpoint: tt.endpoint,
				AllowConnection: func(id domain.ID) bool { return !slices.Contains(tt.deny, id) },
			})
			var got []string
			for _, x := range targets {
				got = append(got, string(x.Connection.ID)+":"+x.Model)
			}
			if !slices.Equal(got, tt.want) {
				t.Errorf("targets = %v, want %v (err %v)", got, tt.want, err)
			}
			if tt.want == nil && (err == nil || apierr.From(err).Kind != tt.kind) {
				t.Errorf("err = %v, want kind %d", err, tt.kind)
			}
		})
	}
}

func TestResolveNothingServes(t *testing.T) {
	t.Parallel()
	snap := &domain.Snapshot{Connections: []*domain.Connection{conn("cu", domain.ProviderCustom)}}
	_, err := routing.Resolve(snap, catalog{"cu": {"a"}}, routing.Query{Model: "b", Endpoint: domain.EndpointGenerate})
	if err == nil || apierr.From(err).Kind != apierr.NotFound {
		t.Errorf("err = %v", err)
	}
	got, err := routing.Resolve(snap, catalog{}, routing.Query{Model: "b", Endpoint: domain.EndpointGenerate})
	if err != nil || len(got) != 1 {
		t.Errorf("unlisted custom connection: %v, %v", got, err)
	}
}

func TestResolvePrefersListing(t *testing.T) {
	t.Parallel()
	snap := &domain.Snapshot{Connections: []*domain.Connection{
		conn("oa", domain.ProviderOpenAI), conn("an", domain.ProviderAnthropic),
		conn("ol", domain.ProviderOllama), conn("cu", domain.ProviderCustom),
	}}
	cat := catalog{
		"oa": {"gpt-6"},
		"an": {"claude-opus-5-5"},
		"ol": {"gpt-oss:20b", "claude-local"},
		"cu": {"gpt-oss:20b"},
	}
	tests := []struct {
		name, model string
		deny        []domain.ID
		want        domain.ID
	}{
		{"listing beats prefix", "gpt-oss:20b", nil, "ol"},
		{"next listing in snapshot order", "gpt-oss:20b", []domain.ID{"ol"}, "cu"},
		{"unlisted alias goes by prefix", "claude-opus-5-5-latest", nil, "an"},
		{"denied listing falls back to prefix", "claude-local", []domain.ID{"ol"}, "an"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got, err := routing.Resolve(snap, cat, routing.Query{
				Model: tt.model, Endpoint: domain.EndpointGenerate,
				AllowConnection: func(id domain.ID) bool { return !slices.Contains(tt.deny, id) },
			})
			if err != nil || len(got) != 1 || got[0].Connection.ID != tt.want {
				t.Errorf("Resolve(%q) = %v, %v, want %s", tt.model, got, err, tt.want)
			}
		})
	}
}
