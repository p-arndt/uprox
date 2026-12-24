package gemini

import (
	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// outputPart is one response part reduced to what the canonical form carries.
type outputPart struct {
	kind llm.BlockKind
	// text is answer text, reasoning text or argument JSON.
	text         string
	callID, name string
	signature    string
}

// readPart returns false for parts that only carry a signature or nothing.
func readPart(p part) (outputPart, bool, error) {
	out := outputPart{kind: llm.BlockText, signature: p.ThoughtSignature}
	switch {
	case p.FunctionCall != nil:
		return readCall(p.FunctionCall, out)
	case p.Thought:
		// Image models think in pictures too; only the text is a summary.
		out.kind = llm.BlockReasoning
	case p.InlineData != nil || p.FileData != nil || p.ExecutableCode != nil || p.CodeExecutionResult != nil:
		return out, false, apierr.New(apierr.UpstreamUnavailable,
			"The model returned media or code execution output, which only the native Gemini API can carry")
	}
	if p.Text != nil {
		out.text = *p.Text
	}
	return out, out.text != "", nil
}

func readCall(call *functionCall, out outputPart) (outputPart, bool, error) {
	if call.Name == "" {
		return out, false, apierr.New(apierr.UpstreamUnavailable, "Gemini returned a function call without a name")
	}
	out.kind, out.name, out.callID, out.text = llm.BlockToolCall, call.Name, call.ID, string(call.Args)
	if out.callID == "" {
		out.callID = newCallID()
	}
	if out.text == "" || out.text == "null" {
		out.text = "{}"
	}
	return out, true, nil
}

func signatureBlob(signature string) *llm.Blob {
	if signature == "" {
		return nil
	}
	return &llm.Blob{Origin: llm.FormatGemini, Data: signature}
}

// stopReason maps a finishReason. It fails for reasons that mean the answer is
// broken, so that it is not passed off as complete.
func stopReason(reason string, calledTool bool) (llm.StopReason, error) {
	switch reason {
	case "", "STOP", "FINISH_REASON_UNSPECIFIED", "OTHER":
		if calledTool {
			return llm.StopTool, nil
		}
		return llm.StopEnd, nil
	case "MAX_TOKENS", "CONTINUATION":
		return llm.StopLength, nil
	case "MALFORMED_FUNCTION_CALL", "UNEXPECTED_TOOL_CALL", "TOO_MANY_TOOL_CALLS",
		"MISSING_THOUGHT_SIGNATURE", "MALFORMED_RESPONSE":
		return "", apierr.New(apierr.UpstreamUnavailable, "Gemini could not complete the answer: %s", reason)
	default:
		// SAFETY, RECITATION and the other policy reasons, including new ones.
		return llm.StopFilter, nil
	}
}
