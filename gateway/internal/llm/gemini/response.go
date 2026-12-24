package gemini

import (
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// DecodeResponse reads a generateContent answer. A blocked prompt is a valid
// answer with no output and the stop reason "filter".
func (Codec) DecodeResponse(body []byte) (*llm.Response, error) {
	var in generateResponse
	if err := json.Unmarshal(body, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "Gemini returned an unreadable response")
	}
	if in.Error != nil {
		return nil, apierr.New(apierr.UpstreamUnavailable, "Gemini error: %s", in.Error.Message)
	}
	out := &llm.Response{ID: in.ResponseID, Model: in.ModelVersion, Usage: in.UsageMetadata.canonical()}
	if len(in.Candidates) == 0 {
		if in.PromptFeedback == nil || in.PromptFeedback.BlockReason == "" {
			return nil, apierr.New(apierr.UpstreamUnavailable, "Gemini returned no answer")
		}
		out.Stop = llm.StopFilter
		return out, nil
	}
	calledTool := false
	for _, p := range in.Candidates[0].Content.Parts {
		read, ok, err := readPart(p)
		if err != nil {
			return nil, err
		}
		calledTool = calledTool || (ok && read.kind == llm.BlockToolCall)
		appendOutput(out, read, ok)
	}
	stop, err := stopReason(in.Candidates[0].FinishReason, calledTool)
	if err != nil {
		return nil, err
	}
	out.Stop = stop
	return out, nil
}

// appendOutput adds a part, placing its signature in a Reasoning item directly
// before it. A thought summary keeps the signature in its own item.
func appendOutput(out *llm.Response, p outputPart, hasContent bool) {
	if p.kind == llm.BlockReasoning {
		if hasContent || p.signature != "" {
			out.Output = append(out.Output, &llm.Reasoning{Text: p.text, Blob: signatureBlob(p.signature)})
		}
		return
	}
	if p.signature != "" {
		appendSignature(out, p.signature)
	}
	if !hasContent {
		return
	}
	if p.kind == llm.BlockToolCall {
		out.Output = append(out.Output, &llm.ToolCall{ID: p.callID, Name: p.name, Arguments: p.text})
		return
	}
	text := llm.Part{Kind: llm.PartText, Text: p.text}
	if n := len(out.Output); n > 0 {
		if m, ok := out.Output[n-1].(*llm.Message); ok {
			m.Parts[0].Text += text.Text
			return
		}
	}
	out.Output = append(out.Output, &llm.Message{Role: llm.RoleAssistant, Parts: []llm.Part{text}})
}

func appendSignature(out *llm.Response, signature string) {
	if n := len(out.Output); n > 0 {
		if r, ok := out.Output[n-1].(*llm.Reasoning); ok && r.Blob == nil {
			r.Blob = signatureBlob(signature)
			return
		}
	}
	out.Output = append(out.Output, &llm.Reasoning{Blob: signatureBlob(signature)})
}
