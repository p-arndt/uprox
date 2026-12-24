package messages

import (
	"encoding/json"
	"strings"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

type wireResponse struct {
	ID           string     `json:"id"`
	Type         string     `json:"type"`
	Role         llm.Role   `json:"role"`
	Model        string     `json:"model"`
	Content      []block    `json:"content"`
	StopReason   *string    `json:"stop_reason"`
	StopSequence *string    `json:"stop_sequence"`
	Usage        *wireUsage `json:"usage"`
}

// DecodeResponse reads a complete answer from Anthropic. Blocks of server tools
// have no canonical form and are skipped.
func (Codec) DecodeResponse(body []byte) (*llm.Response, error) {
	var in wireResponse
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable response")
	}
	if in.Type != "message" {
		return nil, apierr.New(apierr.UpstreamUnavailable, "The provider did not send a message")
	}
	out := &llm.Response{ID: in.ID, Model: in.Model, Stop: decodeStop(deref(in.StopReason)), Usage: in.Usage.canonical()}
	if out.Stop == llm.StopSequence {
		out.Sequence = deref(in.StopSequence)
	}
	var msg *llm.Message
	for _, b := range in.Content {
		switch b.Type {
		case blockText:
			if msg == nil {
				msg = &llm.Message{Role: llm.RoleAssistant}
				out.Output = append(out.Output, msg)
			}
			msg.Parts = append(msg.Parts, llm.Part{Kind: llm.PartText, Text: deref(b.Text)})
			continue
		case blockThinking:
			out.Output = append(out.Output, &llm.Reasoning{Text: deref(b.Thinking), Blob: signatureBlob(deref(b.Signature))})
		case blockRedactedThinking:
			out.Output = append(out.Output, &llm.Reasoning{Blob: redactedBlob(b.Data)})
		case blockToolUse:
			args := "{}"
			if isSet(b.Input) {
				args = string(b.Input)
			}
			out.Output = append(out.Output, &llm.ToolCall{ID: b.ID, Name: b.Name, Arguments: args})
		}
		msg = nil
	}
	return out, nil
}

func signatureBlob(signature string) *llm.Blob {
	if signature == "" {
		return nil
	}
	return &llm.Blob{Origin: llm.FormatMessages, Data: signature}
}

func redactedBlob(data string) *llm.Blob {
	return &llm.Blob{Origin: llm.FormatMessages, Kind: blobKindRedacted, Data: data}
}

// EncodeResponse writes a complete answer for a Messages client.
func (Codec) EncodeResponse(req *llm.Request, resp *llm.Response) ([]byte, error) {
	content := []block{}
	calledTool := false
	for _, item := range resp.Output {
		switch it := item.(type) {
		case *llm.Message:
			for _, p := range it.Parts {
				if p.Kind == llm.PartText || p.Kind == llm.PartRefusal {
					content = append(content, block{Type: blockText, Text: str(p.Text)})
				}
			}
		case *llm.Reasoning:
			content = append(content, thinkingBlock(it))
		case *llm.ToolCall:
			input, err := toolInput(it.Arguments, resp.Stop)
			if err != nil {
				return nil, err
			}
			calledTool = true
			content = append(content, block{Type: blockToolUse, ID: it.ID, Name: it.Name, Input: input})
		}
	}
	model := resp.Model
	if model == "" {
		model = req.Model
	}
	body, err := json.Marshal(wireResponse{
		ID:           messageID(resp.ID),
		Type:         "message",
		Role:         llm.RoleAssistant,
		Model:        model,
		Content:      content,
		StopReason:   str(encodeStop(resp.Stop, calledTool)),
		StopSequence: sequenceFor(resp.Stop, resp.Sequence),
		Usage:        usageFrom(resp.Usage),
	})
	if err != nil {
		return nil, apierr.Wrap(apierr.Internal, err, "Internal gateway error")
	}
	return body, nil
}

// toolInput turns argument text into the object a tool_use block holds. A call
// cut off by the token limit has no complete object, which max_tokens tells the
// client.
func toolInput(args string, stop llm.StopReason) (json.RawMessage, error) {
	switch {
	case strings.TrimSpace(args) == "":
		return json.RawMessage("{}"), nil
	case isObject([]byte(args)):
		return json.RawMessage(args), nil
	case stop == llm.StopLength:
		return json.RawMessage("{}"), nil
	default:
		return nil, apierr.New(apierr.UpstreamUnavailable, "The model returned tool arguments that are not a JSON object")
	}
}

// thinkingBlock renders reasoning for a client. Clients return the signature
// unchanged, so it carries the state of whichever provider produced it.
func thinkingBlock(r *llm.Reasoning) block {
	if data, ok := r.Blob.For(llm.FormatMessages); ok && r.Blob.Kind == blobKindRedacted {
		return block{Type: blockRedactedThinking, Data: data}
	}
	return block{Type: blockThinking, Thinking: str(r.Text), Signature: str(signatureFor(r.Blob))}
}

func signatureFor(b *llm.Blob) string {
	if data, ok := b.For(llm.FormatMessages); ok {
		return data
	}
	if b == nil {
		// A thinking block is invalid without a signature.
		b = &llm.Blob{Origin: "none"}
	}
	return b.Wrap()
}

func messageID(id string) string {
	if id == "" {
		return "msg_uprox"
	}
	return id
}
