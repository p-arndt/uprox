package gateway

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/domain"
	"github.com/p-arndt/uprox/gateway/internal/gateway/rawjson"
	"github.com/p-arndt/uprox/gateway/internal/limits"
	"github.com/p-arndt/uprox/gateway/internal/pricing"
	"github.com/p-arndt/uprox/gateway/internal/routing"
)

const imageTool = "image_generation"

// nestedModel is a model that a request names besides the one it is sent to: an
// advisor, a fallback, the image model behind a tool.
type nestedModel struct {
	path string
	// model is empty when the provider would choose one by itself.
	model string
	image bool
	// alternate models take the place of the requested one instead of running in
	// addition to it.
	alternate bool
	// reported models are named in the answer, which is then charged at their price.
	reported bool
}

// conversationKeys are the top-level members that hold content. Whatever is
// called "model" in there is data. Tools inside a conversation are found apart.
func conversationKeys() []string {
	return []string{
		"model", "messages", "input", "contents", "system", "systemInstruction", "instructions", "prompt",
		"text", "response_format", "output_config", "output_format", "generationConfig",
	}
}

// opaqueKeys hold data or schemas of the client at any depth.
func opaqueKeys() []string {
	return []string{"metadata", "client_metadata", "variables", "headers", "input_schema", "parameters", "schema"}
}

// findNested lists the nested models of a request that is passed through.
func findNested(doc *rawjson.Object) ([]nestedModel, error) {
	f := &nestedFinder{}
	err := doc.Each(func(key string, value json.RawMessage) error {
		switch {
		case key == "input" || key == "messages":
			return f.conversation(key, value)
		case slices.Contains(conversationKeys(), key):
			return nil
		case key == "fallbacks":
			return f.fallbacks(value)
		}
		return f.member(key, key, value)
	})
	return f.found, err
}

type nestedFinder struct{ found []nestedModel }

func (f *nestedFinder) add(n nestedModel) { f.found = append(f.found, n) }

func uncheckable(path string) error {
	return apierr.Field(path, "%s does not name a model in a way that can be checked", path)
}

func malformedAt(path string, err error) error {
	if e, ok := errors.AsType[*apierr.Error](err); ok {
		return e
	}
	return &apierr.Error{Kind: apierr.InvalidRequest, Param: path, Message: path + " is malformed", Err: err}
}

// member looks at one member of an object. Keys are compared without case,
// because some upstreams read them that way.
func (f *nestedFinder) member(key, path string, value json.RawMessage) error {
	if string(value) == "null" || slices.Contains(opaqueKeys(), key) {
		return nil
	}
	switch {
	case strings.EqualFold(key, "model"):
		return f.named(path, value, false)
	case strings.EqualFold(key, "models"):
		return f.each(path, value, func(path string, item json.RawMessage) error { return f.named(path, item, true) })
	case strings.EqualFold(key, "tools"):
		return f.each(path, value, f.tool)
	}
	return f.value(path, value)
}

func (f *nestedFinder) named(path string, value json.RawMessage, alternate bool) error {
	var model string
	if json.Unmarshal(value, &model) != nil || model == "" {
		return uncheckable(path)
	}
	f.add(nestedModel{path: path, model: model, alternate: alternate})
	return nil
}

func (f *nestedFinder) each(path string, value json.RawMessage, fn func(string, json.RawMessage) error) error {
	items, err := rawjson.Elements(value)
	if err != nil {
		return malformedAt(path, err)
	}
	for i, item := range items {
		if err := fn(fmt.Sprintf("%s[%d]", path, i), item); err != nil {
			return err
		}
	}
	return nil
}

func (f *nestedFinder) value(path string, value json.RawMessage) error {
	if len(value) == 0 || value[0] != '{' && value[0] != '[' {
		return nil
	}
	// Decoding every level costs too much for what is usually free of models.
	if !mentions(value, "model") {
		return nil
	}
	if value[0] == '[' {
		return f.each(path, value, f.value)
	}
	doc, err := rawjson.Parse(value)
	if err != nil {
		return malformedAt(path, err)
	}
	return f.members(path, doc)
}

func (f *nestedFinder) members(path string, doc *rawjson.Object) error {
	return doc.Each(func(key string, value json.RawMessage) error { return f.member(key, path+"."+key, value) })
}

// mentions reports whether a word may occur, in any case and behind escapes.
func mentions(raw []byte, word string) bool {
	return bytes.Contains(raw, []byte(`\`+"u")) || bytes.Contains(bytes.ToLower(raw), []byte(word))
}

// tool looks into tools that run at the provider. Those of the client carry a
// schema in which "model" can be an ordinary parameter.
func (f *nestedFinder) tool(path string, value json.RawMessage) error {
	doc, err := rawjson.Parse(value)
	if err == nil {
		err = doc.CheckFold("type", "model", "tools")
	}
	if err != nil {
		return malformedAt(path, err)
	}
	kind, _ := doc.String("type")
	// An MCP toolset lists its tools by name, and one may be called "model".
	if kind == "" || kind == "function" || kind == "custom" || kind == "mcp_toolset" {
		return nil
	}
	before := len(f.found)
	if err := f.members(path, doc); err != nil {
		return err
	}
	if kind != imageTool {
		return nil
	}
	for i := range f.found[before:] {
		if n := &f.found[before+i]; n.path == path+".model" {
			n.image = true
			return nil
		}
	}
	f.add(nestedModel{path: path + ".model", image: true})
	return nil
}

// conversation finds tools that are added in the middle of a conversation.
func (f *nestedFinder) conversation(key string, value json.RawMessage) error {
	if len(value) == 0 || value[0] != '[' || !mentions(value, `"tools"`) && !mentions(value, "tool_addition") {
		return nil
	}
	return f.each(key, value, func(path string, item json.RawMessage) error {
		if item[0] != '{' || !mentions(item, `"tools"`) && !mentions(item, "tool_addition") {
			return nil
		}
		doc, err := rawjson.Parse(item)
		if err == nil {
			err = doc.CheckFold("tools", "content")
		}
		if err != nil {
			return malformedAt(path, err)
		}
		if tools, ok := doc.Get("tools"); ok && tools[0] == '[' {
			if err := f.each(path+".tools", tools, f.tool); err != nil {
				return err
			}
		}
		if content, ok := doc.Get("content"); ok && content[0] == '[' {
			return f.each(path+".content", content, f.addition)
		}
		return nil
	})
}

func (f *nestedFinder) addition(path string, block json.RawMessage) error {
	if block[0] != '{' || !mentions(block, "tool_addition") {
		return nil
	}
	doc, err := rawjson.Parse(block)
	if err != nil {
		return malformedAt(path, err)
	}
	if tool, ok := doc.Get("tool"); ok && tool[0] == '{' {
		return f.tool(path+".tool", tool)
	}
	return nil
}

// fallbacks reads Anthropic's list, or "default", which leaves the choice to the
// provider.
func (f *nestedFinder) fallbacks(value json.RawMessage) error {
	const path = "fallbacks"
	if string(value) == "null" {
		return nil
	}
	if len(value) == 0 || value[0] != '[' {
		f.add(nestedModel{path: path, reported: true})
		return nil
	}
	return f.each(path, value, func(path string, item json.RawMessage) error {
		if item[0] == '"' {
			return f.named(path, item, false)
		}
		before := len(f.found)
		doc, err := rawjson.Parse(item)
		if err != nil {
			return malformedAt(path, err)
		}
		if err := f.members(path, doc); err != nil {
			return err
		}
		if len(f.found) == before {
			return uncheckable(path)
		}
		return nil
	})
}

// checkNested applies the limits of the token to the nested models. They run on
// the connection of the requested one.
func checkNested(c *call, t routing.Target, nested []nestedModel) error {
	token, effective := c.Principal.Token, c.Principal.Limits
	restricted := slices.ContainsFunc(effective.Levels, func(l limits.Level) bool { return l.Limits.AllowedModels != nil })
	budgeted := len(effective.Budgets(c.started)) > 0
	for _, n := range nested {
		if n.image && len(token.Endpoints) > 0 && !slices.Contains(token.Endpoints, domain.EndpointImages) {
			return endpointDenied(token, domain.EndpointImages)
		}
		if n.model == "" {
			if restricted || budgeted && !n.reported {
				return apierr.Field(n.path, "Name the model in %s; the provider's default cannot be checked against your limits", n.path)
			}
			continue
		}
		second := routing.Target{Connection: t.Connection, Model: n.model}
		if n.model != t.Model && !allowsModel(effective, n.model, second) {
			return modelDenied(effective, n.model, second)
		}
	}
	return nil
}

// enforceable refuses a request whose cost a budget could not account for.
func (a *attempt) enforceable(b limits.Budget) error {
	budget := budgetName(b)
	if a.plan.unmetered {
		return apierr.New(apierr.BudgetExceeded, "Realtime sessions cannot be metered, so the %s cannot be enforced", budget)
	}
	if len(a.plan.premium) > 0 {
		e := apierr.New(apierr.BudgetExceeded, "%s selects a rate that is not in the price table, so the %s cannot be enforced",
			a.plan.premium[0], budget)
		e.Param = a.plan.premium[0]
		return e
	}
	// Ollama runs on the operator's own hardware and has no price.
	if a.target.Connection.Provider == domain.ProviderOllama {
		return nil
	}
	names := []string{a.target.Model}
	for _, n := range a.plan.nested {
		if n.model != "" {
			names = append(names, n.model)
		}
	}
	for _, name := range names {
		if _, ok := pricing.Lookup(a.prices, name); !ok {
			return apierr.New(apierr.BudgetExceeded,
				"%s has no price, so the %s cannot be enforced. An administrator can set a price under Models.", name, budget)
		}
	}
	return nil
}

// budgetName reads like: daily budget of project "Billing bot".
func budgetName(b limits.Budget) string {
	window := "daily"
	if b.Key.Window == domain.WindowMonth {
		window = "monthly"
	}
	return window + " budget of " + LevelName(b.Key.Scope, b.Name)
}
