package httpapi

import (
	"math"
	"net/http"
	"strconv"

	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func (p *Public) models(w http.ResponseWriter, r *http.Request) ([]gateway.Model, bool) {
	format := formatOf(r)
	req, err := p.request(r, domain.EndpointModels, format)
	if err != nil {
		writeError(w, r, format, err)
		return nil, false
	}
	models, err := p.opts.Service.ListModels(r.Context(), req)
	if err != nil {
		writeError(w, r, format, err)
		return nil, false
	}
	return models, true
}

func owner(m gateway.Model) string {
	if m.Provider == "" {
		return "uprox" // aliases
	}
	return string(m.Provider)
}

// listModels answers in the shape of the SDK that asks.
func (p *Public) listModels(w http.ResponseWriter, r *http.Request) {
	models, ok := p.models(w, r)
	if !ok {
		return
	}
	if formatOf(r) == llm.FormatMessages {
		writeJSON(w, http.StatusOK, anthropicModels(models))
		return
	}
	data := make([]map[string]any, 0, len(models))
	for _, m := range models {
		// The SDKs require "created"; the providers' dates are not known here.
		data = append(data, map[string]any{"id": m.ID, "object": "model", "created": 0, "owned_by": owner(m)})
	}
	writeJSON(w, http.StatusOK, map[string]any{"object": "list", "data": data})
}

func anthropicModels(models []gateway.Model) map[string]any {
	data := make([]map[string]any, 0, len(models))
	for _, m := range models {
		data = append(data, map[string]any{
			"type": "model", "id": m.ID, "display_name": m.ID,
			// Anthropic documents the epoch as "release date unknown".
			"created_at": "1970-01-01T00:00:00Z",
		})
	}
	out := map[string]any{"data": data, "has_more": false, "first_id": nil, "last_id": nil}
	if len(models) > 0 {
		out["first_id"], out["last_id"] = models[0].ID, models[len(models)-1].ID
	}
	return out
}

// modelInfo answers LiteLLM's /model/info, so that clients which read LiteLLM
// prices compute the same costs as uprox. The long-context card has no place in
// that shape.
func (p *Public) modelInfo(w http.ResponseWriter, r *http.Request) {
	models, ok := p.models(w, r)
	if !ok {
		return
	}
	data := make([]map[string]any, 0, len(models))
	for _, m := range models {
		var card struct{ in, out, read, write *float64 }
		if m.Price != nil {
			card.in, card.out = &m.Price.Input, &m.Price.Output
			card.read, card.write = m.Price.CacheRead, m.Price.CacheWrite
		}
		data = append(data, map[string]any{
			"model_name":     m.ID,
			"litellm_params": map[string]any{"model": m.ID},
			"model_info": map[string]any{
				"key":                             m.ID,
				"litellm_provider":                owner(m),
				"input_cost_per_token":            perToken(card.in),
				"output_cost_per_token":           perToken(card.out),
				"cache_read_input_token_cost":     perToken(card.read),
				"cache_creation_input_token_cost": perToken(card.write),
			},
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"data": data})
}

// perToken converts dollars per million tokens, rounded to hide float noise.
func perToken(perMillion *float64) *float64 {
	if perMillion == nil {
		return nil
	}
	v, err := strconv.ParseFloat(strconv.FormatFloat(*perMillion/1e6, 'g', 12, 64), 64)
	if err != nil || math.IsInf(v, 0) || math.IsNaN(v) {
		return nil
	}
	return &v
}
