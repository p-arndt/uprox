package responses

import "encoding/json"

// wireItem is one input or output item. The pointer fields must appear in some
// item types even when empty, and must not appear in the others.
type wireItem struct {
	ID               string      `json:"id,omitempty"`
	Type             string      `json:"type"`
	Status           string      `json:"status,omitempty"`
	Role             string      `json:"role,omitempty"`
	Content          *[]wirePart `json:"content,omitempty"`
	CallID           string      `json:"call_id,omitempty"`
	Name             string      `json:"name,omitempty"`
	Namespace        string      `json:"namespace,omitempty"`
	Arguments        *string     `json:"arguments,omitempty"`
	Input            *string     `json:"input,omitempty"`
	Output           any         `json:"output,omitempty"`
	Summary          *[]wirePart `json:"summary,omitempty"`
	EncryptedContent string      `json:"encrypted_content,omitempty"`
}

type wirePart struct {
	Type        string             `json:"type"`
	Text        *string            `json:"text,omitempty"`
	Refusal     *string            `json:"refusal,omitempty"`
	ImageURL    string             `json:"image_url,omitempty"`
	Detail      string             `json:"detail,omitempty"`
	FileData    string             `json:"file_data,omitempty"`
	FileURL     string             `json:"file_url,omitempty"`
	Filename    string             `json:"filename,omitempty"`
	Annotations *[]json.RawMessage `json:"annotations,omitempty"`
	Logprobs    *[]json.RawMessage `json:"logprobs,omitempty"`
}

func textPart(kind, text string) wirePart { return wirePart{Type: kind, Text: &text} }

func outputText(text string) wirePart {
	p := textPart("output_text", text)
	p.Annotations, p.Logprobs = &[]json.RawMessage{}, &[]json.RawMessage{}
	return p
}

func refusalPart(text string) wirePart { return wirePart{Type: "refusal", Refusal: &text} }

type wireTool struct {
	Type        string          `json:"type"`
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters"`
	Strict      bool            `json:"strict"`
}

type wireNamedChoice struct {
	Type string `json:"type"`
	Name string `json:"name"`
}

type wireReasoning struct {
	Effort  string `json:"effort,omitempty"`
	Summary string `json:"summary,omitempty"`
}

type wireText struct {
	Format wireFormat `json:"format"`
}

type wireFormat struct {
	Type   string          `json:"type"`
	Name   string          `json:"name,omitempty"`
	Schema json.RawMessage `json:"schema,omitempty"`
	Strict *bool           `json:"strict,omitempty"`
}

type wireUsage struct {
	InputTokens   int64         `json:"input_tokens"`
	InputDetails  inputDetails  `json:"input_tokens_details"`
	OutputTokens  int64         `json:"output_tokens"`
	OutputDetails outputDetails `json:"output_tokens_details"`
	TotalTokens   int64         `json:"total_tokens"`
}

type inputDetails struct {
	CachedTokens     int64 `json:"cached_tokens"`
	CacheWriteTokens int64 `json:"cache_write_tokens"`
}

type outputDetails struct {
	ReasoningTokens int64 `json:"reasoning_tokens"`
}

type wireError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

type incompleteDetails struct {
	Reason string `json:"reason"`
}
