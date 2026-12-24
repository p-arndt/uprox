package messages

import (
	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// thinkingPlan is what the request asks of the model after adapting to it.
type thinkingPlan struct {
	thinking *thinking
	effort   llm.Effort
	// on is true when the model was asked to think, which restricts sampling.
	on      bool
	dropped bool
}

func planThinking(c capabilities, req *llm.Request, maxTokens int) thinkingPlan {
	r := req.Reasoning
	switch {
	case r == nil:
		return thinkingPlan{}
	case r.Effort == llm.EffortNone:
		return planOff(c)
	}
	var p thinkingPlan
	switch {
	case c.budgeted && (r.BudgetTokens != nil || !c.adaptive):
		p = planBudget(c, req, maxTokens)
	default:
		effort := r.Effort
		if effort == "" && r.BudgetTokens != nil {
			effort = effortFor(*r.BudgetTokens)
		}
		p = thinkingPlan{thinking: &thinking{Type: "adaptive"}, effort: c.effort.clamp(effort), on: true}
	}
	if p.on && r.IncludeText {
		p.thinking.Display = "summarized"
	}
	return p
}

func planOff(c capabilities) thinkingPlan {
	switch c.off {
	case offDisabled:
		return thinkingPlan{thinking: &thinking{Type: "disabled"}}
	case offBetween:
		return thinkingPlan{thinking: &thinking{Type: "between_tools"}}
	case offImpossible:
		return thinkingPlan{effort: c.effort.clamp(llm.EffortNone)}
	default:
		return thinkingPlan{}
	}
}

// planBudget asks for thinking with budget_tokens. The API rejects it without
// room below max_tokens, or when the running tool turn has lost its thinking.
func planBudget(c capabilities, req *llm.Request, maxTokens int) thinkingPlan {
	r := req.Reasoning
	p := thinkingPlan{effort: c.effort.clamp(r.Effort)}
	if maxTokens <= minBudget || openToolTurnWithoutThinking(req.Items) {
		p.dropped = true
		return p
	}
	budget := budgetFor(r.Effort)
	if r.BudgetTokens != nil {
		budget = *r.BudgetTokens
	}
	budget = max(min(budget, maxTokens-1), minBudget)
	p.thinking = &thinking{Type: "enabled", BudgetTokens: &budget}
	p.on = true
	return p
}

// openToolTurnWithoutThinking reports whether the request continues a tool loop
// that has no thinking block which can be sent back. A loop is one assistant
// turn: it ends only where the user speaks without returning a tool result.
func openToolTurnWithoutThinking(items []llm.Item) bool {
	var called, thought, result, spoke bool
	// assistant records an item of the model, which closes the user's side.
	assistant := func() {
		if spoke && !result {
			called, thought = false, false
		}
		result, spoke = false, false
	}
	for _, item := range items {
		switch it := item.(type) {
		case *llm.ToolCall:
			assistant()
			called = true
		case *llm.Reasoning:
			assistant()
			if _, ok := it.Blob.For(llm.FormatMessages); ok {
				thought = true
			}
		case *llm.Message:
			switch it.Role {
			case llm.RoleAssistant:
				assistant()
			case llm.RoleUser:
				spoke = true
			case llm.RoleSystem:
			}
		case *llm.ToolResult:
			result = true
		}
	}
	return result && called && !thought
}

// sampling returns the temperature and top_p to send. Defaults are left out,
// which keeps the request valid under every API version and model.
func sampling(c capabilities, thinkingOn bool, req *llm.Request) (temperature, topP *float64, err error) {
	if t := req.Temperature; t != nil && *t != 1 {
		if !c.freeSampling || thinkingOn || *t < 0 || *t > 1 {
			return nil, nil, apierr.Field("temperature", "this model does not accept this temperature")
		}
		temperature = t
	}
	// Models with fixed sampling treat 0.99 and above as their default.
	if p := req.TopP; p != nil && *p != 1 && (c.freeSampling || *p < 0.99) {
		lowest := 0.0
		if thinkingOn {
			lowest = 0.95
		}
		if !c.freeSampling || *p < lowest || *p > 1 {
			return nil, nil, apierr.Field("top_p", "this model does not accept this top_p")
		}
		if temperature != nil {
			return nil, nil, apierr.Field("top_p", "this model accepts temperature or top_p, not both")
		}
		topP = p
	}
	return temperature, topP, nil
}
