package gateway

import (
	"context"
	"net/url"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/gateway/usage"
	"github.com/p-arndt/uprox/gateway/internal/llm/gemini"
	"github.com/p-arndt/uprox/gateway/internal/provider"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// azureAudioVersion is the first dated API that serves gpt-4o-transcribe.
const azureAudioVersion = "2025-03-01-preview"

// endpointURL addresses an OpenAI-compatible endpoint. Azure's v1 surface lacks
// audio, which still lives under the deployment's dated address.
func endpointURL(t routing.Target, path string) (string, error) {
	base, err := provider.BaseURL(t.Connection)
	if err != nil {
		return "", misconfigured(err)
	}
	if t.Connection.Provider != domain.ProviderAzure || !strings.HasPrefix(path, "/audio/") {
		return base + path, nil
	}
	if !safeSegment(t.Model) {
		return "", apierr.Field("model", "Invalid model name")
	}
	return strings.TrimSuffix(base, "/v1") + "/deployments/" + url.PathEscape(t.Model) + path +
		"?api-version=" + azureAudioVersion, nil
}

// safeSegment accepts names that stay one path segment at any provider.
func safeSegment(s string) bool {
	return s != "" && s != "." && s != ".." && !strings.ContainsAny(s, "/\\:?#%")
}

// jsonEndpoint runs an endpoint whose JSON body names the model at the top.
func (s *Service) jsonEndpoint(ctx context.Context, req *Request, planFor func(routing.Target, *rawjson.Object) (*plan, error)) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		doc, model, err := parseBody(c.Body)
		if err != nil {
			return nil, err
		}
		targets, err := s.resolve(c, model)
		if err != nil {
			return nil, err
		}
		return s.route(ctx, c, targets, func(t routing.Target) (*plan, error) {
			p, err := planFor(t, doc)
			if err == nil {
				p.promptBytes = promptSize(doc.Raw())
			}
			return p, err
		})
	})
}

func forward(t routing.Target, path string, body []byte) (*plan, error) {
	target, err := endpointURL(t, path)
	if err != nil {
		return nil, err
	}
	return jsonPlan(target, body), nil
}

// forwardNative sends a body on with another model name.
func forwardNative(t routing.Target, path string, doc *rawjson.Object) (*plan, error) {
	p, err := forward(t, path, doc.SetString("model", t.Model))
	if err != nil {
		return nil, err
	}
	return p, p.inspect(doc)
}

// Embeddings serves /v1/embeddings.
func (s *Service) Embeddings(ctx context.Context, req *Request) (*Reply, error) {
	return s.jsonEndpoint(ctx, req, func(t routing.Target, doc *rawjson.Object) (*plan, error) {
		serve := geminiEmbeddings
		if t.Connection.Provider != domain.ProviderGemini {
			serve = func(t routing.Target, doc *rawjson.Object) (*plan, error) {
				return forwardNative(t, "/embeddings", doc)
			}
		}
		p, err := serve(t, doc)
		if err == nil {
			p.cacheBody = doc.Raw()
		}
		return p, err
	})
}

func geminiEmbeddings(t routing.Target, doc *rawjson.Object) (*plan, error) {
	path, body, err := gemini.EmbeddingsRequest(doc.SetString("model", t.Model))
	if err != nil {
		return nil, err
	}
	p, err := forward(t, path, body)
	if err != nil {
		return nil, err
	}
	if doc.Has("user") {
		p.dropped = []string{"user"}
	}
	p.convert = func(answer []byte) (converted, error) {
		out, err := gemini.EmbeddingsResponse(t.Model, answer)
		if err != nil {
			return converted{}, err
		}
		if out, err = gemini.FormatEmbeddings(doc.Raw(), out); err != nil {
			return converted{}, err
		}
		u, known := gemini.NativeUsage(answer)
		return converted{body: out, usage: usage.Single(u), known: known}, nil
	}
	return p, nil
}

// GenerateImage serves /v1/images/generations.
func (s *Service) GenerateImage(ctx context.Context, req *Request) (*Reply, error) {
	return s.jsonEndpoint(ctx, req, func(t routing.Target, doc *rawjson.Object) (*plan, error) {
		p, err := forwardNative(t, "/images/generations", doc)
		if err == nil {
			p.media = true
		}
		return p, err
	})
}

// RealtimeSecret serves /v1/realtime/client_secrets. The session itself runs
// between the client and the provider, so its usage never passes through here.
func (s *Service) RealtimeSecret(ctx context.Context, req *Request) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		doc, err := parseObject(c.Body)
		if err != nil {
			return nil, err
		}
		path, model, err := realtimeModel(doc.Raw())
		if err != nil {
			return nil, malformedAt("session", err)
		}
		if model == "" {
			// The provider would pick a default that no allowlist has seen.
			return nil, apierr.Field("session.model", "Missing required field: session.model")
		}
		targets, err := s.resolve(c, model)
		if err != nil {
			return nil, err
		}
		return s.route(ctx, c, targets, func(t routing.Target) (*plan, error) {
			body, err := rawjson.SetStringAt(doc.Raw(), t.Model, path...)
			if err != nil {
				return nil, malformedAt("session", err)
			}
			p, err := forward(t, "/realtime/client_secrets", body)
			if err != nil {
				return nil, err
			}
			p.unmetered = true
			// A session can name further models, above all for transcription.
			session, err := parseObject(body)
			if err != nil {
				return nil, err
			}
			return p, p.inspect(session)
		})
	})
}

func transcriptionPath() []string {
	return []string{"session", "audio", "input", "transcription", "model"}
}

// realtimeModel finds the model that routes the request and where it stands.
func realtimeModel(body []byte) (path []string, model string, err error) {
	for _, path := range [][]string{{"session", "model"}, transcriptionPath()} {
		model, _, err := rawjson.Find(body, path...)
		if err != nil || model != "" {
			return path, model, err
		}
	}
	return nil, "", nil
}

// firstConnection returns the preferred connection of one kind that the token
// may use, for requests that name no model.
func (c *call) firstConnection(kind domain.ProviderKind) (routing.Target, error) {
	var refused *domain.Connection
	for _, conn := range c.Principal.Snapshot.Connections {
		if conn.Provider != kind {
			continue
		}
		if c.Principal.Limits.AllowsConnection(conn.ID) {
			return routing.Target{Connection: conn}, nil
		}
		if refused == nil {
			refused = conn
		}
	}
	d, _ := provider.Lookup(kind)
	if refused != nil {
		return routing.Target{}, connectionDenied(c.Principal.Limits, refused, d.Label)
	}
	return routing.Target{}, apierr.New(apierr.NotFound, "No connection to %s is configured", d.Label)
}

func pick(query url.Values, names ...string) url.Values {
	out := make(url.Values)
	for _, name := range names {
		if query.Has(name) {
			out[name] = query[name]
		}
	}
	return out
}
