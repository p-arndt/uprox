package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/provider"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

const generateMethod = "generateContent"

// nativeEndpoint is the allowlist of native Gemini methods and the permission
// each needs. Other methods manage files, caches and tuned models of the shared
// provider account.
func nativeEndpoint(method string) (ep domain.Endpoint, billed, ok bool) {
	switch method {
	case generateMethod, "streamGenerateContent":
		return domain.EndpointGenerate, true, true
	case "countTokens":
		return domain.EndpointGenerate, false, true
	case "embedContent", "batchEmbedContents":
		return domain.EndpointEmbeddings, true, true
	}
	return domain.EndpointGenerate, false, false
}

func splitAction(action string) (name, method string) {
	if i := strings.LastIndexByte(action, ':'); i >= 0 {
		return action[:i], action[i+1:]
	}
	return action, ""
}

// AdmitNative is Admit for NativeGemini, whose method decides which permission a
// request needs and under which route it is logged.
func (s *Service) AdmitNative(ctx context.Context, req *Request, action string) error {
	_, method := splitAction(action)
	endpoint, _, supported := nativeEndpoint(method)
	req.Endpoint = endpoint
	if supported {
		req.Route += ":" + method
	}
	return s.Admit(ctx, req)
}

// NativeGemini serves POST /v1beta/models/{model}:{method}. action is the part
// of the path after "models/". The request must have passed AdmitNative.
func (s *Service) NativeGemini(ctx context.Context, req *Request, action string) (*Reply, error) {
	name, method := splitAction(action)
	_, billed, supported := nativeEndpoint(method)
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		if !supported {
			return nil, apierr.New(apierr.InvalidRequest, "Unsupported method; use generateContent, "+
				"streamGenerateContent, countTokens, embedContent or batchEmbedContents")
		}
		doc, err := parseObject(c.Body)
		if err != nil {
			return nil, err
		}
		targets, err := s.resolve(c, name)
		if err != nil {
			return nil, err
		}
		if targets = onlyProvider(targets, domain.ProviderGemini); len(targets) == 0 {
			return nil, apierr.Field("model", "Model %q is not a Gemini model; use /v1/responses for it", name)
		}
		return s.route(ctx, c, targets, func(t routing.Target) (*plan, error) {
			p, err := nativePlan(c, t, method, doc)
			if err == nil {
				p.unbilled = !billed
			}
			return p, err
		})
	})
}

func nativePlan(c *call, t routing.Target, method string, doc *rawjson.Object) (*plan, error) {
	target, err := nativeURL(t)
	if err != nil {
		return nil, err
	}
	target += ":" + method
	if c.Query.Get("alt") == "sse" {
		target += "?alt=sse"
	}
	body, err := pinModels(doc, "models/"+t.Model)
	if err != nil {
		return nil, err
	}
	p := jsonPlan(target, body)
	p.format = llm.FormatGemini
	p.promptBytes = promptSize(doc.Raw())
	p.maxOutput = outputLimit(llm.FormatGemini, doc)
	p.premium = findPremium(doc)
	if c.Endpoint == domain.EndpointEmbeddings || method != "countTokens" && deterministic(llm.FormatGemini, doc) {
		p.cacheBody = doc.Raw()
	}
	return p, nil
}

func nativeURL(t routing.Target) (string, error) {
	if !safeSegment(t.Model) {
		return "", apierr.Field("model", "Invalid model name")
	}
	url, err := provider.GenerationURL(t.Connection, llm.FormatGemini, t.Model, false)
	if err != nil {
		return "", misconfigured(err)
	}
	return strings.TrimSuffix(url, ":"+generateMethod), nil
}

// pinModels rewrites every model a native body repeats, so that it cannot name
// another one than the address that was checked.
func pinModels(doc *rawjson.Object, model string) ([]byte, error) {
	var err error
	if doc.Has("model") {
		if doc, err = parseObject(doc.SetString("model", model)); err != nil {
			return nil, err
		}
	}
	if raw, ok := doc.Get("requests"); ok {
		list, err := rawjson.MapArray(raw, func(item json.RawMessage) ([]byte, error) {
			return rawjson.SetStringAt(item, model, "model")
		})
		if err != nil {
			return nil, malformed("requests", err)
		}
		if doc, err = parseObject(doc.Set("requests", list)); err != nil {
			return nil, err
		}
	}
	if raw, ok := doc.Get("generateContentRequest"); ok {
		inner, err := rawjson.SetStringAt(raw, model, "model")
		if err != nil {
			return nil, malformed("generateContentRequest", err)
		}
		return doc.Set("generateContentRequest", inner), nil
	}
	return doc.Raw(), nil
}

func malformed(field string, err error) error {
	return &apierr.Error{Kind: apierr.InvalidRequest, Param: field, Message: field + " is malformed", Err: err}
}

// NativeGeminiModels serves GET /v1beta/models and /v1beta/models/{model}. name
// is empty for the list.
func (s *Service) NativeGeminiModels(ctx context.Context, req *Request, name string) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		c.model = name
		target, err := c.firstConnection(domain.ProviderGemini)
		if err != nil {
			return nil, err
		}
		target.Model = name
		if name != "" && (!safeSegment(name) || !allowsTarget(c.Principal.Limits, name, target)) {
			return nil, apierr.New(apierr.NotFound, "Model %q was not found", name)
		}
		return s.route(ctx, c, []routing.Target{target}, func(t routing.Target) (*plan, error) {
			return nativeModelsPlan(c, t)
		})
	})
}

func nativeModelsPlan(c *call, t routing.Target) (*plan, error) {
	p := &plan{method: http.MethodGet, format: llm.FormatGemini, unbilled: true}
	if t.Model != "" {
		var err error
		p.url, err = nativeURL(t)
		return p, err
	}
	base, err := provider.BaseURL(t.Connection)
	if err != nil {
		return nil, misconfigured(err)
	}
	p.url = base + "/models"
	if query := pick(c.Query, "pageSize", "pageToken").Encode(); query != "" {
		p.url += "?" + query
	}
	p.convert = func(body []byte) (converted, error) {
		out, err := filterNativeModels(c, t.Connection, body)
		return converted{body: out}, err
	}
	return p, nil
}

// filterNativeModels removes the models the token may not use.
func filterNativeModels(c *call, conn *domain.Connection, body []byte) ([]byte, error) {
	var in struct {
		Models        []json.RawMessage `json:"models"`
		NextPageToken string            `json:"nextPageToken,omitempty"`
	}
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, err
	}
	kept := []json.RawMessage{}
	for _, raw := range in.Models {
		name, _ := rawjson.Lookup(raw, "name")
		name = strings.TrimPrefix(name, "models/")
		if name != "" && allowsTarget(c.Principal.Limits, name, routing.Target{Connection: conn, Model: name}) {
			kept = append(kept, raw)
		}
	}
	in.Models = kept
	return json.Marshal(in)
}
