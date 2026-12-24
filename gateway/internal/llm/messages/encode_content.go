package messages

import (
	"encoding/base64"
	"encoding/json"
	"slices"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// conversation builds the alternating turns Anthropic expects.
type conversation struct {
	system []block
	turns  []upstreamMessage
}

func (c *conversation) add(role llm.Role, blocks ...block) {
	if len(blocks) == 0 {
		return
	}
	if n := len(c.turns); n > 0 && c.turns[n-1].Role == role {
		c.turns[n-1].Content = append(c.turns[n-1].Content, blocks...)
		return
	}
	c.turns = append(c.turns, upstreamMessage{Role: role, Content: blocks})
}

func encodeItems(items []llm.Item) ([]block, []upstreamMessage, error) {
	c := &conversation{turns: []upstreamMessage{}}
	leading := true
	for _, item := range items {
		msg, isMessage := item.(*llm.Message)
		leading = leading && isMessage && msg.Role == llm.RoleSystem
		if leading {
			blocks, err := textBlocks(msg.Parts)
			if err != nil {
				return nil, nil, err
			}
			c.system = append(c.system, blocks...)
			continue
		}
		if err := c.item(item); err != nil {
			return nil, nil, err
		}
	}
	// Anthropic wants the results of a tool call before any other user content.
	for _, t := range c.turns {
		if t.Role == llm.RoleUser {
			slices.SortStableFunc(t.Content, func(a, b block) int { return resultRank(a) - resultRank(b) })
		}
	}
	return c.system, c.turns, nil
}

func resultRank(b block) int {
	if b.Type == blockToolResult {
		return 0
	}
	return 1
}

func (c *conversation) item(item llm.Item) error {
	switch it := item.(type) {
	case *llm.Message:
		return c.message(it)
	case *llm.Reasoning:
		c.reasoning(it)
	case *llm.ToolCall:
		input := json.RawMessage(strings.TrimSpace(it.Arguments))
		if len(input) == 0 {
			input = json.RawMessage("{}")
		}
		if !isObject(input) {
			return apierr.Field("arguments", "tool call arguments must be a JSON object")
		}
		c.add(llm.RoleAssistant, block{Type: blockToolUse, ID: toolID(it.ID), Name: it.Name, Input: input})
	case *llm.ToolResult:
		return c.toolResult(it)
	}
	return nil
}

func (c *conversation) message(m *llm.Message) error {
	role := m.Role
	var blocks []block
	var err error
	switch role {
	case llm.RoleAssistant, llm.RoleSystem:
		blocks, err = textBlocks(m.Parts)
	default:
		blocks, err = contentBlocks(m.Parts)
	}
	if err != nil {
		return err
	}
	if role != llm.RoleAssistant {
		role = llm.RoleUser
	}
	c.add(role, blocks...)
	return nil
}

// reasoning sends a thinking block back only when Anthropic signed it; any
// other reasoning would be rejected.
func (c *conversation) reasoning(r *llm.Reasoning) {
	data, ok := r.Blob.For(llm.FormatMessages)
	if !ok || data == "" {
		return
	}
	if r.Blob.Kind == blobKindRedacted {
		c.add(llm.RoleAssistant, block{Type: blockRedactedThinking, Data: data})
		return
	}
	c.add(llm.RoleAssistant, block{Type: blockThinking, Thinking: str(r.Text), Signature: str(data)})
}

func (c *conversation) toolResult(r *llm.ToolResult) error {
	blocks, err := contentBlocks(r.Parts)
	if err != nil {
		return err
	}
	out := block{Type: blockToolResult, ToolUseID: toolID(r.CallID), IsError: r.Error}
	if len(blocks) > 0 {
		if out.Content, err = json.Marshal(blocks); err != nil {
			return apierr.Wrap(apierr.Internal, err, "Internal gateway error")
		}
	}
	c.add(llm.RoleUser, out)
	return nil
}

// toolID maps an id of another provider into the characters Anthropic accepts.
// It is applied to calls and results alike, so they stay paired.
func toolID(id string) string {
	return strings.Map(func(r rune) rune {
		if r == '-' || r == '_' || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			return r
		}
		return '_'
	}, id)
}

// textBlocks converts parts for places that only take text. Empty text is
// left out because Anthropic rejects it.
func textBlocks(parts []llm.Part) ([]block, error) {
	var out []block
	for _, p := range parts {
		if p.Kind != llm.PartText && p.Kind != llm.PartRefusal {
			return nil, apierr.Field("messages", "Anthropic models accept only text in system and assistant messages")
		}
		if p.Text != "" {
			out = append(out, block{Type: blockText, Text: str(p.Text)})
		}
	}
	return out, nil
}

func contentBlocks(parts []llm.Part) ([]block, error) {
	var out []block
	for _, p := range parts {
		switch p.Kind {
		case llm.PartImage:
			s := &source{Type: "base64", MediaType: p.MediaType, Data: p.Data}
			if p.URL != "" {
				s = &source{Type: "url", URL: p.URL}
			}
			out = append(out, block{Type: blockImage, Source: s})
		case llm.PartFile:
			b, err := documentBlock(p)
			if err != nil {
				return nil, err
			}
			out = append(out, b)
		default:
			if p.Text != "" {
				out = append(out, block{Type: blockText, Text: str(p.Text)})
			}
		}
	}
	return out, nil
}

func documentBlock(p llm.Part) (block, error) {
	out := block{Type: blockDocument, Title: p.Filename}
	switch {
	case p.URL != "":
		out.Source = &source{Type: "url", URL: p.URL}
	case p.MediaType == mediaPDF:
		out.Source = &source{Type: "base64", MediaType: p.MediaType, Data: p.Data}
	case strings.HasPrefix(p.MediaType, "text/"):
		text, err := base64.StdEncoding.DecodeString(p.Data)
		if err != nil {
			return block{}, apierr.Field("messages", "a text file is not valid base64")
		}
		out.Source = &source{Type: "text", MediaType: mediaText, Data: string(text)}
	default:
		return block{}, apierr.Field("messages", "Anthropic models accept only PDF and text files")
	}
	return out, nil
}
