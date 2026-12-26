package responses

import (
	"encoding/json"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// wireResponse is the response object. Official SDKs expect the echoed request
// fields to be present even when they are empty.
type wireResponse struct {
	ID                 string             `json:"id"`
	Object             string             `json:"object"`
	CreatedAt          int64              `json:"created_at"`
	Status             string             `json:"status"`
	Error              *wireError         `json:"error"`
	IncompleteDetails  *incompleteDetails `json:"incomplete_details"`
	Instructions       *string            `json:"instructions"`
	MaxOutputTokens    *int               `json:"max_output_tokens"`
	Model              string             `json:"model"`
	Output             []wireItem         `json:"output"`
	ParallelToolCalls  bool               `json:"parallel_tool_calls"`
	PreviousResponseID *string            `json:"previous_response_id"`
	Reasoning          wireReasoningEcho  `json:"reasoning"`
	Store              bool               `json:"store"`
	Temperature        *float64           `json:"temperature"`
	Text               wireText           `json:"text"`
	ToolChoice         any                `json:"tool_choice"`
	Tools              []json.RawMessage  `json:"tools"`
	TopP               *float64           `json:"top_p"`
	Truncation         string             `json:"truncation"`
	Metadata           struct{}           `json:"metadata"`
	Usage              *wireUsage         `json:"usage"`
}

type wireReasoningEcho struct {
	Effort  *string `json:"effort"`
	Summary *string `json:"summary"`
}

// newResponse builds an in-progress response object that echoes the request.
func newResponse(req *llm.Request, id, model string) wireResponse {
	out := wireResponse{
		ID: id, Object: "response", CreatedAt: time.Now().Unix(), Status: "in_progress",
		Model: model, Output: []wireItem{}, ParallelToolCalls: true,
		Text: wireText{Format: wireFormat{Type: "text"}}, ToolChoice: llm.ToolChoiceAuto,
		Tools: []json.RawMessage{}, Truncation: "disabled",
	}
	if req == nil {
		return out
	}
	if out.Model == "" {
		out.Model = req.Model
	}
	out.MaxOutputTokens, out.Temperature, out.TopP = req.MaxOutputTokens, req.Temperature, req.TopP
	if req.ParallelToolCalls != nil {
		out.ParallelToolCalls = *req.ParallelToolCalls
	}
	if text := encodeText(req.Output); text != nil {
		out.Text = *text
	}
	if choice := encodeChoice(req.ToolChoice); choice != nil {
		out.ToolChoice = choice
	}
	if tool := toolNamed(req, req.ToolChoice.Name); tool.Custom {
		out.ToolChoice = wireNamedChoice{Type: "custom", Name: req.ToolChoice.Name}
	}
	if len(req.ToolEcho) > 0 {
		out.Tools = req.ToolEcho
	}
	if r := encodeReasoning(req.Reasoning); r != nil {
		if r.Effort != "" {
			out.Reasoning.Effort = &r.Effort
		}
		if r.Summary != "" {
			out.Reasoning.Summary = &r.Summary
		}
	}
	return out
}

// finish sets the final state of the response.
func (r *wireResponse) finish(stop llm.StopReason, usage llm.Usage) {
	r.Status = "completed"
	switch stop {
	case llm.StopLength:
		r.Status, r.IncompleteDetails = "incomplete", &incompleteDetails{Reason: "max_output_tokens"}
	case llm.StopFilter:
		r.Status, r.IncompleteDetails = "incomplete", &incompleteDetails{Reason: "content_filter"}
	case llm.StopEnd, llm.StopTool, llm.StopRefusal, llm.StopSequence:
	}
	r.Usage = &wireUsage{
		InputTokens:   usage.Input,
		InputDetails:  inputDetails{CachedTokens: usage.CacheRead, CacheWriteTokens: usage.CacheWrite},
		OutputTokens:  usage.Output,
		OutputDetails: outputDetails{ReasoningTokens: usage.Reasoning},
		TotalTokens:   usage.Input + usage.Output,
	}
}

// clientBlob passes state of this format through and tags state of others, so
// that it finds its way back to its origin on a later turn.
func clientBlob(b *llm.Blob) string {
	if b == nil {
		return ""
	}
	if data, ok := b.For(llm.FormatResponses); ok {
		return data
	}
	return b.Wrap()
}

// EncodeResponse builds a response object.
func (Codec) EncodeResponse(req *llm.Request, resp *llm.Response) ([]byte, error) {
	out := newResponse(req, keepID(resp.ID, "resp_"), resp.Model)
	for _, item := range resp.Output {
		switch it := item.(type) {
		case *llm.Reasoning:
			wi := reasoningItem(newID("rs_"), it.Text, clientBlob(it.Blob))
			out.Output = append(out.Output, wi)
		case *llm.ToolCall:
			call := callItem(req, it.ID, it.Name, "completed")
			call.setArguments(orEmptyObject(it.Arguments))
			out.Output = append(out.Output, call)
		case *llm.Message:
			parts := make([]wirePart, 0, len(it.Parts))
			for _, p := range it.Parts {
				switch p.Kind {
				case llm.PartText:
					parts = append(parts, outputText(p.Text))
				case llm.PartRefusal:
					parts = append(parts, refusalPart(p.Text))
				case llm.PartImage, llm.PartFile: // answers carry no media
				}
			}
			out.Output = append(out.Output, wireItem{
				ID: newID("msg_"), Type: "message", Status: "completed", Role: "assistant", Content: &parts,
			})
		}
	}
	out.finish(resp.Stop, resp.Usage)
	if n := len(out.Output); n > 0 && out.Status == "incomplete" && out.Output[n-1].Status != "" {
		out.Output[n-1].Status = "incomplete"
	}
	return json.Marshal(out)
}
