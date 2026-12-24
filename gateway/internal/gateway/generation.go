package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"slices"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/llm/responses"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
	"github.com/p-arndt/uprox/gateway/internal/provider"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

// fallbackMaxTokens is sent to Anthropic, which requires a limit, when neither
// the client nor the price table knows one.
const fallbackMaxTokens = 8192

// Generate serves /v1/responses, /v1/messages and /v1/chat/completions.
func (s *Service) Generate(ctx context.Context, req *Request) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		doc, model, err := parseBody(c.Body)
		if err != nil {
			return nil, err
		}
		if c.Format == llm.FormatResponses && doc.Bool("background") {
			// The answer would arrive after the request has ended, where it can
			// neither be fetched through the gateway nor billed.
			return nil, apierr.Field("background", "background responses are not supported")
		}
		targets, err := s.resolve(c, model)
		if err != nil {
			return nil, err
		}
		g := &generation{call: c, doc: doc}
		return s.route(ctx, c, targets, g.plan)
	})
}

// parseBody returns the request object and its required model.
func parseBody(body []byte) (*rawjson.Object, string, error) {
	doc, err := parseObject(body)
	if err != nil {
		return nil, "", err
	}
	model, ok := doc.String("model")
	if !ok || model == "" {
		return nil, "", apierr.Field("model", "Missing required field: model")
	}
	return doc, model, nil
}

// routedKeys are the fields that decide about a request. Some upstreams match
// keys without regard to case, so another spelling could mean something here
// that it does not mean there.
func routedKeys() []string {
	return []string{
		"model", "models", "stream", "stream_options", "tools", "fallbacks", "background", "input", "messages",
		"service_tier", "speed", "inference_geo", "max_tokens", "max_output_tokens", "max_completion_tokens", "n",
	}
}

func parseObject(body []byte) (*rawjson.Object, error) {
	doc, err := rawjson.Parse(body)
	if err == nil {
		err = doc.CheckFold(routedKeys()...)
	}
	if folded, ok := errors.AsType[*rawjson.FoldedKeyError](err); ok {
		return nil, apierr.Field(folded.Expected, "The field %.100q must be spelled %q", folded.Key, folded.Expected)
	}
	if dup, ok := errors.AsType[*rawjson.DuplicateKeyError](err); ok {
		return nil, apierr.Field(dup.Key, "The request body has the field %.100q twice", dup.Key)
	}
	if errors.Is(err, rawjson.ErrTooMany) || errors.Is(err, rawjson.ErrTooDeep) {
		return nil, apierr.Wrap(apierr.InvalidRequest, err, "The request body has too many values or is nested too deeply")
	}
	if err != nil {
		return nil, apierr.Wrap(apierr.InvalidRequest, err, "The request body must be a JSON object")
	}
	return doc, nil
}

// generation plans text requests for any target.
type generation struct {
	call *call
	doc  *rawjson.Object
	// decoded is the canonical request, kept because fallbacks need it again.
	decoded *llm.Request
	// native is doc without the reasoning of other providers.
	native *rawjson.Object
}

func (g *generation) plan(t routing.Target) (*plan, error) {
	formats := provider.NativeFormats(t.Connection)
	if len(formats) == 0 {
		return nil, misconfigured(errors.New("provider has no generation format"))
	}
	if !slices.Contains(formats, g.call.Format) {
		return g.translate(t, formats[0])
	}
	if g.call.Format == llm.FormatChat && slices.Contains(formats, llm.FormatResponses) && chatRefusesTools(g.doc, t.Model) {
		return g.translate(t, llm.FormatResponses)
	}
	return g.passThrough(t)
}

// chatRefusesTools is true for a Chat request whose function tools the model
// takes only through the Responses API.
func chatRefusesTools(doc *rawjson.Object, model string) bool {
	effort, _ := doc.String("reasoning_effort")
	if !responses.ChatRefusesTools(model, llm.Effort(effort)) {
		return false
	}
	raw, _ := doc.Get("tools")
	// Malformed tools are the provider's to refuse.
	tools, err := rawjson.Elements(raw)
	return err == nil && slices.ContainsFunc(tools, func(tool json.RawMessage) bool {
		kind, _ := rawjson.Lookup(tool, "type")
		return kind == "function"
	})
}

// base fills what both ways of serving a target share.
func (g *generation) base(t routing.Target, format llm.Format, body []byte) (*plan, error) {
	url, err := provider.GenerationURL(t.Connection, format, t.Model, g.doc.Bool("stream"))
	if err != nil {
		return nil, misconfigured(err)
	}
	p := jsonPlan(url, body)
	p.header = clientHeaders(g.call, t.Connection)
	p.format = format
	p.promptBytes = promptSize(g.doc.Raw())
	p.maxOutput = outputLimit(g.call.Format, g.doc)
	if deterministic(g.call.Format, g.doc) {
		p.cacheBody = g.doc.Raw()
	}
	return p, nil
}

func jsonPlan(url string, body []byte) *plan {
	return &plan{
		url:         url,
		contentType: "application/json",
		open:        func() (io.Reader, int64) { return bytes.NewReader(body), int64(len(body)) },
		references:  func() ([]string, error) { return fileReferences(body) },
	}
}

func (g *generation) passThrough(t routing.Target) (*plan, error) {
	if g.native == nil {
		native, err := withoutForeignState(g.doc, g.call.Format)
		if err != nil {
			return nil, err
		}
		g.native = native
	}
	body := g.native.SetString("model", t.Model)
	hide := false
	if g.call.Format == llm.FormatChat && g.doc.Bool("stream") {
		var err error
		if body, hide, err = requestUsage(body); err != nil {
			return nil, err
		}
	}
	p, err := g.base(t, g.call.Format, body)
	if err != nil {
		return nil, err
	}
	p.hideUsage = hide
	return p, p.inspect(g.native)
}

// requestUsage makes a Chat stream report its usage. added is true when the
// client had not asked for that itself.
func requestUsage(body []byte) (out []byte, added bool, err error) {
	doc, err := parseObject(body)
	if err != nil {
		return nil, false, err
	}
	raw, _ := doc.Get("stream_options")
	if len(raw) == 0 || string(raw) == "null" {
		raw = []byte("{}")
	}
	options, err := rawjson.Parse(raw)
	if err != nil {
		return nil, false, apierr.Field("stream_options", "stream_options must be an object")
	}
	if options.Bool("include_usage") {
		return body, false, nil
	}
	return doc.Set("stream_options", options.Set("include_usage", []byte("true"))), true, nil
}

func (g *generation) translate(t routing.Target, format llm.Format) (*plan, error) {
	client, err := clientCodec(g.call.Format)
	if err != nil {
		return nil, err
	}
	native, err := upstreamCodec(format)
	if err != nil {
		return nil, err
	}
	if g.decoded == nil {
		if g.decoded, err = client.DecodeRequest(g.doc.Raw()); err != nil {
			return nil, err
		}
	}
	upstream := *g.decoded
	upstream.Model = t.Model
	// Streams always report usage to the gateway; the client's encoder decides
	// what the client sees of it.
	upstream.StreamUsage = upstream.Stream
	if format == llm.FormatMessages && upstream.MaxOutputTokens == nil {
		limit := g.maxTokens(t)
		upstream.MaxOutputTokens = &limit
	}
	body, dropped, err := native.EncodeRequest(&upstream)
	if err != nil {
		return nil, err
	}
	p, err := g.base(t, format, body)
	if err != nil {
		return nil, err
	}
	// A limit that the gateway filled in says nothing about the answer, and
	// reserving all of it would block a small budget with one request.
	if limit := g.decoded.MaxOutputTokens; limit != nil {
		p.maxOutput = max(p.maxOutput, *limit)
	}
	p.dropped = dropped
	p.convert = convertWith(native, client, g.decoded)
	if g.decoded.Stream {
		p.stream = func() *translator { return newTranslator(native, client, g.decoded) }
	}
	return p, nil
}

func (g *generation) maxTokens(t routing.Target) int {
	if price, ok := pricing.Lookup(g.call.Principal.Snapshot.Prices, t.Model); ok && price.MaxOutputTokens > 0 {
		return price.MaxOutputTokens
	}
	return fallbackMaxTokens
}

// CountTokens serves /v1/messages/count_tokens, which only Anthropic offers.
func (s *Service) CountTokens(ctx context.Context, req *Request) (*Reply, error) {
	return s.run(ctx, req, func(c *call) (*Reply, error) {
		doc, model, err := parseBody(c.Body)
		if err != nil {
			return nil, err
		}
		targets, err := s.resolve(c, model)
		if err != nil {
			return nil, err
		}
		targets = onlyProvider(targets, domain.ProviderAnthropic)
		if len(targets) == 0 {
			return nil, apierr.Field("model", "Tokens can only be counted for Anthropic models, and %q is not one", model)
		}
		return s.route(ctx, c, targets, func(t routing.Target) (*plan, error) {
			url, err := provider.GenerationURL(t.Connection, llm.FormatMessages, t.Model, false)
			if err != nil {
				return nil, misconfigured(err)
			}
			p := jsonPlan(url+"/count_tokens", doc.SetString("model", t.Model))
			p.header = clientHeaders(c, t.Connection)
			p.format = llm.FormatMessages
			p.unbilled = true
			return p, nil
		})
	})
}

func onlyProvider(targets []routing.Target, kind domain.ProviderKind) []routing.Target {
	return slices.DeleteFunc(targets, func(t routing.Target) bool { return t.Connection.Provider != kind })
}
