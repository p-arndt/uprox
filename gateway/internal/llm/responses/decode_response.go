package responses

import (
	"encoding/json"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// upstreamResponse holds the parts of a provider's response object that the
// canonical form keeps.
type upstreamResponse struct {
	ID                string             `json:"id"`
	Model             string             `json:"model"`
	Status            string             `json:"status"`
	Error             *wireError         `json:"error"`
	IncompleteDetails *incompleteDetails `json:"incomplete_details"`
	Output            []upstreamItem     `json:"output"`
	Usage             *wireUsage         `json:"usage"`
}

type upstreamItem struct {
	ID               string         `json:"id"`
	Type             string         `json:"type"`
	CallID           string         `json:"call_id"`
	Name             string         `json:"name"`
	Arguments        string         `json:"arguments"`
	Content          []upstreamPart `json:"content"`
	Summary          []upstreamPart `json:"summary"`
	EncryptedContent string         `json:"encrypted_content"`
}

type upstreamPart struct {
	Type    string `json:"type"`
	Text    string `json:"text"`
	Refusal string `json:"refusal"`
}

func (it *upstreamItem) reasoningText() string {
	parts := it.Summary
	if len(parts) == 0 {
		parts = it.Content
	}
	texts := make([]string, 0, len(parts))
	for _, p := range parts {
		texts = append(texts, p.Text)
	}
	return strings.Join(texts, "\n\n")
}

func (it *upstreamItem) callID() string {
	if it.CallID != "" {
		return it.CallID
	}
	return newID("call_")
}

// canonical returns nil for items that have no canonical form. Providers only
// produce those for hosted tools, which are never requested.
func (it *upstreamItem) canonical() llm.Item {
	switch it.Type {
	case "reasoning":
		return &llm.Reasoning{Text: it.reasoningText(), Blob: llm.UnwrapBlob(it.EncryptedContent, llm.FormatResponses)}
	case "function_call":
		return &llm.ToolCall{ID: it.callID(), Name: it.Name, Arguments: orEmptyObject(it.Arguments)}
	case "message":
		var parts []llm.Part
		for _, p := range it.Content {
			switch p.Type {
			case "output_text":
				parts = append(parts, llm.Part{Kind: llm.PartText, Text: p.Text})
			case "refusal":
				parts = append(parts, llm.Part{Kind: llm.PartRefusal, Text: p.Refusal})
			}
		}
		if len(parts) > 0 {
			return &llm.Message{Role: llm.RoleAssistant, Parts: parts}
		}
	}
	return nil
}

func (r *upstreamResponse) stop(calledTool, refused bool) llm.StopReason {
	if r.Status == "incomplete" {
		if r.IncompleteDetails != nil && r.IncompleteDetails.Reason == "content_filter" {
			return llm.StopFilter
		}
		return llm.StopLength
	}
	switch {
	case calledTool:
		return llm.StopTool
	case refused:
		return llm.StopRefusal
	}
	return llm.StopEnd
}

func decodeUsage(u *wireUsage) llm.Usage {
	if u == nil {
		return llm.Usage{}
	}
	return llm.Usage{
		Input: u.InputTokens, Output: u.OutputTokens,
		CacheRead: u.InputDetails.CachedTokens, CacheWrite: u.InputDetails.CacheWriteTokens,
		Reasoning: u.OutputDetails.ReasoningTokens,
	}
}

// DecodeResponse reads a provider's response object.
func (Codec) DecodeResponse(body []byte) (*llm.Response, error) {
	var in upstreamResponse
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable response")
	}
	if in.Error != nil {
		return nil, apierr.New(apierr.UpstreamUnavailable, "provider error: %s", in.Error.Message)
	}
	if in.Status != "completed" && in.Status != "incomplete" {
		return nil, apierr.New(apierr.UpstreamUnavailable, "The provider did not finish the response")
	}
	out := &llm.Response{ID: in.ID, Model: in.Model, Usage: decodeUsage(in.Usage)}
	calledTool, refused := false, false
	for i := range in.Output {
		item := in.Output[i].canonical()
		if item == nil {
			continue
		}
		switch it := item.(type) {
		case *llm.ToolCall:
			calledTool = true
		case *llm.Message:
			for _, p := range it.Parts {
				refused = refused || p.Kind == llm.PartRefusal
			}
		}
		out.Output = append(out.Output, item)
	}
	out.Stop = in.stop(calledTool, refused)
	return out, nil
}
