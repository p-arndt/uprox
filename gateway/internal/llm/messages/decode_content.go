package messages

import (
	"encoding/base64"
	"encoding/json"
	"fmt"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func (d *requestDecoder) conversation(system, messages json.RawMessage) error {
	if isSet(system) {
		if err := d.system("system", system); err != nil {
			return err
		}
	}
	var list []wireMessage
	if isSet(messages) {
		if err := into("messages", messages, &list); err != nil {
			return err
		}
	}
	if len(list) == 0 {
		return apierr.Field("messages", "messages must not be empty")
	}
	for i, m := range list {
		if err := d.message(fmt.Sprintf("messages[%d]", i), m); err != nil {
			return err
		}
	}
	return nil
}

func (d *requestDecoder) message(param string, m wireMessage) error {
	switch role := llm.Role(m.Role); role {
	case llm.RoleSystem:
		// A system turn may carry only a change of effort.
		if m.OutputConfig != nil && m.OutputConfig.Effort != "" {
			d.effort = m.OutputConfig.Effort
		}
		if !isSet(m.Content) {
			return nil
		}
		return d.system(param+".content", m.Content)
	case llm.RoleUser, llm.RoleAssistant:
		blocks, err := blockList(param+".content", m.Content)
		if err != nil {
			return err
		}
		return d.turn(param, role, blocks)
	default:
		return apierr.Field(param+".role", "role must be user, assistant or system")
	}
}

func (d *requestDecoder) system(param string, raw json.RawMessage) error {
	blocks, err := blockList(param, raw)
	if err != nil {
		return err
	}
	msg := &llm.Message{Role: llm.RoleSystem}
	for i, b := range blocks {
		at := fmt.Sprintf("%s[%d]", param, i)
		d.blockHints(b)
		// Tool changes belong to a turn, never to the top-level system field.
		if param != "system" && (b.Type == blockToolAddition || b.Type == blockToolRemoval) {
			if err := d.toolChange(at, b); err != nil {
				return err
			}
			continue
		}
		if b.Type != blockText {
			return unsupportedBlock(at, b.Type)
		}
		msg.Parts = append(msg.Parts, llm.Part{Kind: llm.PartText, Text: deref(b.Text)})
	}
	if len(msg.Parts) > 0 {
		d.req.Items = append(d.req.Items, msg)
	}
	return nil
}

// turn splits one wire message into items, keeping the order of its blocks.
func (d *requestDecoder) turn(param string, role llm.Role, blocks []block) error {
	var msg *llm.Message
	add := func(item llm.Item) {
		d.req.Items = append(d.req.Items, item)
		msg = nil
	}
	for i, b := range blocks {
		at := fmt.Sprintf("%s.content[%d]", param, i)
		d.blockHints(b)
		assistant := role == llm.RoleAssistant
		switch {
		case b.Type == blockThinking && assistant:
			add(&llm.Reasoning{Text: deref(b.Thinking), Blob: llm.UnwrapBlob(deref(b.Signature), llm.FormatMessages)})
		case b.Type == blockRedactedThinking && assistant:
			blob := llm.UnwrapBlob(b.Data, llm.FormatMessages)
			if blob != nil && blob.Origin == llm.FormatMessages {
				blob.Kind = blobKindRedacted
			}
			add(&llm.Reasoning{Blob: blob})
		case b.Type == blockToolUse && assistant:
			call, err := toolCall(at, b)
			if err != nil {
				return err
			}
			add(call)
		case b.Type == blockToolResult && !assistant:
			result, err := d.toolResult(at, b)
			if err != nil {
				return err
			}
			add(result)
		case b.Type == blockText, !assistant && (b.Type == blockImage || b.Type == blockDocument):
			parts, err := d.parts(at, b)
			if err != nil {
				return err
			}
			if msg == nil {
				msg = &llm.Message{Role: role}
				d.req.Items = append(d.req.Items, msg)
			}
			msg.Parts = append(msg.Parts, parts...)
		default:
			return unsupportedBlock(at, b.Type)
		}
	}
	return nil
}

// unsupportedBlock names the type, which clients match to choose a fallback.
func unsupportedBlock(param, kind string) error {
	return apierr.Field(param+".type", "%s.type: content block type '%.64s' is not supported for this model", param, kind)
}

func toolCall(param string, b block) (*llm.ToolCall, error) {
	if b.ID == "" || b.Name == "" {
		return nil, apierr.Field(param, "tool_use needs an id and a name")
	}
	args := "{}"
	if isSet(b.Input) {
		if !isObject(b.Input) {
			return nil, apierr.Field(param+".input", "input must be an object")
		}
		args = string(b.Input)
	}
	return &llm.ToolCall{ID: b.ID, Name: b.Name, Arguments: args}, nil
}

func (d *requestDecoder) toolResult(param string, b block) (*llm.ToolResult, error) {
	if b.ToolUseID == "" {
		return nil, apierr.Field(param+".tool_use_id", "tool_use_id is required")
	}
	result := &llm.ToolResult{CallID: b.ToolUseID, Error: b.IsError}
	if !isSet(b.Content) {
		return result, nil
	}
	blocks, err := blockList(param+".content", b.Content)
	if err != nil {
		return nil, err
	}
	for i, inner := range blocks {
		d.blockHints(inner)
		at := fmt.Sprintf("%s.content[%d]", param, i)
		// Deferred tools are all loaded for other providers, so a reference to
		// one only has to stay readable.
		if inner.Type == blockToolReference {
			d.hint(blockToolReference)
			d.tools.offer(inner.ToolName, true)
			result.Parts = append(result.Parts, llm.Part{Kind: llm.PartText, Text: "Tool available: " + inner.ToolName})
			continue
		}
		parts, err := d.parts(at, inner)
		if err != nil {
			return nil, err
		}
		result.Parts = append(result.Parts, parts...)
	}
	return result, nil
}

// parts converts a text, image or document block.
func (d *requestDecoder) parts(param string, b block) ([]llm.Part, error) {
	switch b.Type {
	case blockText:
		return []llm.Part{{Kind: llm.PartText, Text: deref(b.Text)}}, nil
	case blockImage:
		return mediaPart(param, llm.PartImage, b)
	case blockDocument:
		return d.document(param, b)
	default:
		return nil, unsupportedBlock(param, b.Type)
	}
}

func (d *requestDecoder) document(param string, b block) ([]llm.Part, error) {
	if b.Context != "" {
		return nil, apierr.Field(param+".context", "document context is only available on Anthropic models")
	}
	var citations struct {
		Enabled bool `json:"enabled"`
	}
	if isSet(b.Citations) && json.Unmarshal(b.Citations, &citations) == nil && citations.Enabled {
		return nil, apierr.Field(param+".citations", "citations are only available on Anthropic models")
	}
	if b.Source == nil || b.Source.Type != "content" {
		return mediaPart(param, llm.PartFile, b)
	}
	// A content source is a list of ordinary blocks under one title.
	blocks, err := blockList(param+".source.content", b.Source.Content)
	if err != nil {
		return nil, err
	}
	var out []llm.Part
	for i, inner := range blocks {
		if inner.Type != blockText && inner.Type != blockImage {
			return nil, apierr.Field(fmt.Sprintf("%s.source.content[%d]", param, i), "only text and images are allowed")
		}
		parts, err := d.parts(fmt.Sprintf("%s.source.content[%d]", param, i), inner)
		if err != nil {
			return nil, err
		}
		out = append(out, parts...)
	}
	return out, nil
}

func mediaPart(param string, kind llm.PartKind, b block) ([]llm.Part, error) {
	s := b.Source
	if s == nil {
		return nil, apierr.Field(param+".source", "source is required")
	}
	part := llm.Part{Kind: kind, Filename: b.Title}
	switch {
	case s.Type == "base64" && s.Data != "" && s.MediaType != "":
		part.MediaType, part.Data = s.MediaType, s.Data
	case s.Type == "url" && s.URL != "":
		part.URL = s.URL
	case s.Type == "text" && kind == llm.PartFile:
		part.MediaType, part.Data = mediaText, base64.StdEncoding.EncodeToString([]byte(s.Data))
	default:
		return nil, apierr.Field(param+".source", "source must be base64 data or a url")
	}
	return []llm.Part{part}, nil
}

// blockList reads content that is either a string or a list of blocks.
func blockList(param string, raw json.RawMessage) ([]block, error) {
	var text string
	if json.Unmarshal(raw, &text) == nil && isSet(raw) {
		return []block{{Type: blockText, Text: &text}}, nil
	}
	var blocks []block
	if !isSet(raw) || json.Unmarshal(raw, &blocks) != nil {
		return nil, apierr.Field(param, "%s must be a string or a list of content blocks", param)
	}
	return blocks, nil
}

func (d *requestDecoder) blockHints(b block) {
	if isSet(b.CacheControl) {
		d.hint("cache_control")
	}
	// Citations on text are a list; on documents they are a setting.
	var cited []json.RawMessage
	if b.Type == blockText && json.Unmarshal(b.Citations, &cited) == nil && len(cited) > 0 {
		d.hint("citations")
	}
}
