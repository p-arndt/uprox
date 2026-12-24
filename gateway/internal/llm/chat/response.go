package chat

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type wireResponse struct {
	ID      string       `json:"id"`
	Object  string       `json:"object"`
	Created int64        `json:"created"`
	Model   string       `json:"model"`
	Choices []wireChoice `json:"choices"`
	Usage   *wireUsage   `json:"usage"`
	Error   *wireError   `json:"error,omitempty"`
}

type wireChoice struct {
	Index        int           `json:"index"`
	Message      answerMessage `json:"message"`
	FinishReason string        `json:"finish_reason"`
}

// answerMessage differs from wireMessage because an answer always carries
// content and refusal, as null when empty.
type answerMessage struct {
	Role             string         `json:"role"`
	Content          *string        `json:"content"`
	Refusal          *string        `json:"refusal"`
	ReasoningContent string         `json:"reasoning_content,omitempty"`
	Reasoning        string         `json:"reasoning,omitempty"`
	ToolCalls        []wireToolCall `json:"tool_calls,omitempty"`
}

// EncodeResponse builds a chat.completion object.
func (Codec) EncodeResponse(req *llm.Request, resp *llm.Response) ([]byte, error) {
	msg := answerMessage{Role: "assistant"}
	var text, refusal, reasoning strings.Builder
	for _, item := range resp.Output {
		switch it := item.(type) {
		case *llm.Reasoning:
			reasoning.WriteString(it.Text)
		case *llm.ToolCall:
			msg.ToolCalls = append(msg.ToolCalls, wireToolCall{ID: it.ID, Type: "function", Function: wireFunction{
				Name: it.Name, Arguments: arguments(orEmptyObject(it.Arguments)),
			}})
		case *llm.Message:
			for _, p := range it.Parts {
				switch p.Kind {
				case llm.PartText:
					text.WriteString(p.Text)
				case llm.PartRefusal:
					refusal.WriteString(p.Text)
				case llm.PartImage, llm.PartFile: // answers carry no media
				}
			}
		}
	}
	msg.ReasoningContent = reasoning.String()
	if s := text.String(); s != "" {
		msg.Content = &s
	}
	if s := refusal.String(); s != "" {
		msg.Refusal = &s
	}
	return json.Marshal(wireResponse{
		ID:      completionID(resp.ID),
		Object:  "chat.completion",
		Created: time.Now().Unix(),
		Model:   modelName(resp.Model, req),
		Choices: []wireChoice{{Message: msg, FinishReason: finishReason(resp.Stop, len(msg.ToolCalls) > 0)}},
		Usage:   encodeUsage(resp.Usage),
	})
}

func completionID(id string) string {
	if strings.HasPrefix(id, "chatcmpl-") {
		return id
	}
	return newID("chatcmpl-")
}

func modelName(model string, req *llm.Request) string {
	if model == "" && req != nil {
		return req.Model
	}
	return model
}

func finishReason(stop llm.StopReason, calledTool bool) string {
	switch stop {
	case llm.StopLength:
		return "length"
	case llm.StopFilter:
		return "content_filter"
	case llm.StopTool:
		return "tool_calls"
	case llm.StopEnd, llm.StopRefusal, llm.StopSequence:
	}
	if calledTool {
		return "tool_calls"
	}
	return "stop"
}

// stopReason reads the finish reasons of OpenAI and compatible servers. Many of
// the latter report "stop" after a tool call.
func stopReason(finish string, calledTool, refused bool) llm.StopReason {
	switch finish {
	case "length", "max_tokens", "model_length":
		return llm.StopLength
	case "content_filter":
		return llm.StopFilter
	case "tool_calls", "function_call", "tool_use":
		return llm.StopTool
	}
	switch {
	case calledTool:
		return llm.StopTool
	case refused:
		return llm.StopRefusal
	}
	return llm.StopEnd
}

func encodeUsage(u llm.Usage) *wireUsage {
	return &wireUsage{
		PromptTokens:     u.Input,
		CompletionTokens: u.Output,
		TotalTokens:      u.Input + u.Output,
		PromptDetails:    &promptDetails{CachedTokens: u.CacheRead, CacheWriteTokens: u.CacheWrite},
		OutputDetails:    &completionDetails{ReasoningTokens: u.Reasoning},
	}
}

func decodeUsage(u *wireUsage) llm.Usage {
	if u == nil {
		return llm.Usage{}
	}
	out := llm.Usage{Input: u.PromptTokens, Output: u.CompletionTokens}
	if d := u.PromptDetails; d != nil {
		out.CacheRead, out.CacheWrite = d.CachedTokens, d.CacheWriteTokens
	}
	if d := u.OutputDetails; d != nil {
		out.Reasoning = d.ReasoningTokens
	}
	return out
}

// DecodeResponse reads a provider's chat.completion object.
func (Codec) DecodeResponse(body []byte) (*llm.Response, error) {
	var in wireResponse
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable response")
	}
	if in.Error != nil {
		return nil, apierr.New(apierr.UpstreamUnavailable, "provider error: %s", in.Error.Message)
	}
	if len(in.Choices) == 0 {
		return nil, apierr.New(apierr.UpstreamUnavailable, "The provider sent no choices")
	}
	choice := in.Choices[0]
	out := &llm.Response{ID: in.ID, Model: in.Model, Usage: decodeUsage(in.Usage)}
	if out.ID == "" {
		out.ID = newID("chatcmpl-")
	}
	out.Output = decodeAnswer(choice.Message)
	m := choice.Message
	out.Stop = stopReason(choice.FinishReason, len(m.ToolCalls) > 0, m.Refusal != nil && *m.Refusal != "")
	return out, nil
}

func decodeAnswer(m answerMessage) []llm.Item {
	var out []llm.Item
	reasoning := m.ReasoningContent
	if reasoning == "" {
		reasoning = m.Reasoning
	}
	if reasoning != "" {
		out = append(out, &llm.Reasoning{Text: reasoning})
	}
	var parts []llm.Part
	if m.Content != nil && *m.Content != "" {
		parts = append(parts, llm.Part{Kind: llm.PartText, Text: *m.Content})
	}
	if m.Refusal != nil && *m.Refusal != "" {
		parts = append(parts, llm.Part{Kind: llm.PartRefusal, Text: *m.Refusal})
	}
	if len(parts) > 0 {
		out = append(out, &llm.Message{Role: llm.RoleAssistant, Parts: parts})
	}
	for _, c := range m.ToolCalls {
		id := c.ID
		if id == "" {
			id = newID("call_")
		}
		out = append(out, &llm.ToolCall{ID: id, Name: c.Function.Name, Arguments: orEmptyObject(string(c.Function.Arguments))})
	}
	return out
}
