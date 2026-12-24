package gateway

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
)

// premiumField is a request field that selects a rate, with the values that cost
// no more than the price table says. Every other value counts as premium, so
// that a tier nobody has heard of yet is not taken for the standard one.
type premiumField struct {
	name     string
	ordinary []string
}

// premiumRates follows the pricing pages of OpenAI (service_tier fast, priority,
// ultrafast), Anthropic (speed fast, inference_geo us) and Gemini (priority).
// OpenAI's regional surcharge depends on the host and has no field.
func premiumRates() []premiumField {
	tiers := []string{"", "auto", "default", "standard", "standard_only", "flex", "unspecified"}
	return []premiumField{
		{"service_tier", tiers},
		{"serviceTier", tiers},
		{"speed", []string{"", "standard"}},
		{"inference_geo", []string{"", "global", "not_available"}},
	}
}

// findPremium lists the fields that make a request dearer than its rate card.
func findPremium(doc *rawjson.Object) []string {
	found := premiumMembers(doc, "")
	raw, ok := doc.Get("fallbacks")
	if !ok {
		return found
	}
	entries, err := rawjson.Elements(raw)
	if err != nil {
		return found // not a list, which findNested judges
	}
	for i, entry := range entries {
		if inner, err := rawjson.Parse(entry); err == nil {
			found = append(found, premiumMembers(inner, fmt.Sprintf("fallbacks[%d].", i))...)
		}
	}
	return found
}

func premiumMembers(doc *rawjson.Object, prefix string) []string {
	var found []string
	for _, f := range premiumRates() {
		if !doc.Has(f.name) {
			continue
		}
		raw, _ := doc.Get(f.name)
		var value string
		if json.Unmarshal(raw, &value) != nil || !slices.Contains(f.ordinary, strings.ToLower(value)) {
			found = append(found, prefix+f.name)
		}
	}
	return found
}
