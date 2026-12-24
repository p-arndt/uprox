package gateway

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

const cacheWriteTimeout = 5 * time.Second

// ignoredFields do not influence the answer. The model is part of the key under
// the name it is sent with.
func ignoredFields() []string {
	return []string{"model", "user", "metadata", "store", "safety_identifier", "prompt_cache_key"}
}

// deterministic reports whether a client can expect the same answer again. With
// default sampling it expects variety, and a request that refers to stored state
// means something else each time.
func deterministic(format llm.Format, doc *rawjson.Object) bool {
	sampling := doc
	if format == llm.FormatGemini {
		if sampling = child(doc, "generationConfig"); sampling == nil {
			return false
		}
	}
	if doc.Has("previous_response_id") || doc.Has("conversation") || doc.Bool("store") {
		return false
	}
	if sampling.Has("seed") {
		return true
	}
	raw, ok := sampling.Get("temperature")
	var temperature float64
	return ok && string(raw) != "null" && json.Unmarshal(raw, &temperature) == nil && temperature == 0
}

// cacheKey is empty when the request must not be cached.
func cacheKey(c *call, a *attempt) string {
	if c.Principal.Limits.CacheTTL <= 0 || a.plan.cacheBody == nil {
		return ""
	}
	body, err := canonical(a.plan.cacheBody)
	if err != nil {
		return ""
	}
	h := sha256.New()
	for _, part := range []string{
		// The project comes first: answers never cross projects.
		string(c.Principal.Token.ProjectID),
		c.Route, string(c.Format),
		string(a.target.Connection.ID), a.target.Model,
		c.Query.Get("alt"),
		c.Header.Get("Anthropic-Version"), c.Header.Get("Anthropic-Beta"), c.Header.Get("Openai-Beta"),
		string(body),
	} {
		// Lengths keep neighbouring parts from running into each other.
		_, _ = fmt.Fprintf(h, "%d:%s", len(part), part)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// canonical sorts all keys and drops fields that do not matter.
func canonical(body []byte) ([]byte, error) {
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber() // large integers must not collapse into one another
	var doc map[string]any
	if err := dec.Decode(&doc); err != nil {
		return nil, err
	}
	for _, key := range ignoredFields() {
		delete(doc, key)
	}
	return json.Marshal(doc)
}

// replay answers from the cache, or returns nil.
func (s *Service) replay(ctx context.Context, c *call, a *attempt) *Reply {
	if a.cacheKey = cacheKey(c, a); a.cacheKey == "" {
		return nil
	}
	hit, err := s.Cache.Get(ctx, a.cacheKey)
	if err != nil {
		s.Log.WarnContext(ctx, "response cache not readable", "request_id", c.ID, "error", err)
	}
	if err != nil || hit == nil {
		return nil
	}
	free := domain.USD(0)
	s.record(ctx, c, outcome{
		status: domain.StatusOK, code: hit.StatusCode, detail: "cache hit",
		cost: &free, replayed: hit, firstByte: c.elapsed(s.now()),
	})
	s.Metrics.CacheHit()
	header := http.Header{"Content-Type": {hit.ContentType}, HeaderCache: {"HIT"}}
	for _, name := range a.plan.dropped {
		header.Add(HeaderDropped, name)
	}
	return &Reply{Status: hit.StatusCode, Header: header, Body: hit.Body}
}

// store writes a good answer to the cache without delaying the client.
func (s *Service) store(ctx context.Context, c *call, a *attempt, o outcome, code int, contentType string, body []byte) {
	if a.cacheKey == "" || code != http.StatusOK || len(body) == 0 || len(body) > maxKept || unfinished(body) {
		return
	}
	select {
	case s.slots <- struct{}{}:
	default:
		return
	}
	entry := &domain.CachedResponse{
		StatusCode: code, ContentType: contentType, Body: slices.Clone(body), Cost: o.cost, Usage: o.usage,
	}
	key, ttl := a.cacheKey, c.Principal.Limits.CacheTTL
	ctx = context.WithoutCancel(ctx)
	s.background.Go(func() {
		defer func() { <-s.slots }()
		ctx, cancel := context.WithTimeout(ctx, cacheWriteTimeout)
		defer cancel()
		if err := s.Cache.Put(ctx, key, entry, ttl); err != nil {
			s.Log.WarnContext(ctx, "response not cached", "error", err)
		}
	})
}

// unfinished recognises a Responses answer that failed although its HTTP status
// is 200.
func unfinished(body []byte) bool {
	status, ok := rawjson.Lookup(body, "status")
	return ok && status != "completed"
}
