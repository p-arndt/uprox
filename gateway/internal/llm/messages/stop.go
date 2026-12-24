package messages

import "github.com/p-arndt/uprox/gateway/internal/llm"

// decodeStop maps a stop_reason. A schema_enforcement_failed answer must be
// treated as unusable, which the canonical form can only say as cut off.
func decodeStop(reason string) llm.StopReason {
	switch reason {
	case "max_tokens", "model_context_window_exceeded", "schema_enforcement_failed":
		return llm.StopLength
	case "tool_use":
		return llm.StopTool
	case "refusal":
		return llm.StopRefusal
	case "stop_sequence":
		return llm.StopSequence
	default: // end_turn, pause_turn
		return llm.StopEnd
	}
}

// sequenceFor is the stop_sequence field: null unless a named sequence ended the
// answer.
func sequenceFor(stop llm.StopReason, sequence string) *string {
	if stop != llm.StopSequence || sequence == "" {
		return nil
	}
	return &sequence
}

// encodeStop maps a canonical stop reason. Providers of other formats report a
// plain end for an answer that calls tools, which Messages clients would not run.
func encodeStop(stop llm.StopReason, calledTool bool) string {
	switch stop {
	case llm.StopLength:
		return "max_tokens"
	case llm.StopTool:
		return "tool_use"
	case llm.StopSequence:
		return "stop_sequence"
	case llm.StopFilter, llm.StopRefusal:
		return "refusal"
	default:
		if calledTool {
			return "tool_use"
		}
		return "end_turn"
	}
}
