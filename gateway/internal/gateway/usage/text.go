package usage

import (
	"bytes"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

// generatedKeys lists the members that hold generated text, by format. Everything
// else in an event is framing or repeats what was sent before.
func generatedKeys(format llm.Format) []string {
	switch format {
	case llm.FormatResponses:
		return []string{"delta"}
	case llm.FormatMessages:
		return []string{"text", "thinking", "partial_json"}
	case llm.FormatGemini:
		return []string{"text"}
	case llm.FormatChat:
		return []string{"content", "reasoning_content", "reasoning", "refusal", "arguments"}
	}
	return []string{"delta", "text"}
}

// TextBytes adds up the generated text in one event or answer. It reads the raw
// bytes, since decoding every delta of every stream would cost more than the
// figure is worth; escapes make it err upwards.
func TextBytes(format llm.Format, data []byte) int {
	keys := generatedKeys(format)
	total := 0
	wanted := false
	for pos := 0; pos < len(data); pos++ {
		switch data[pos] {
		case '"':
			start := pos + 1
			pos = stringEnd(data, start)
			text := data[start:min(pos, len(data))]
			if isKey(data, pos+1) {
				wanted = false
				for _, k := range keys {
					wanted = wanted || string(text) == k
				}
			} else if wanted {
				total += len(text)
			}
		case ',', '{', '}':
			wanted = false
		}
	}
	return total
}

// stringEnd returns the index of the closing quote, or the length of data.
func stringEnd(data []byte, pos int) int {
	for ; pos < len(data); pos++ {
		switch data[pos] {
		case '\\':
			pos++
		case '"':
			return pos
		}
	}
	return len(data)
}

func isKey(data []byte, pos int) bool {
	if pos >= len(data) {
		return false
	}
	return bytes.HasPrefix(bytes.TrimLeft(data[pos:], " \t\r\n"), []byte(":"))
}
