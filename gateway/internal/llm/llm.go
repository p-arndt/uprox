// Package llm defines the canonical form of a text generation request. Every
// wire format translates to and from it, so n formats need n codecs instead of
// one translator per pair.
package llm

import "encoding/json"

// Format is a wire format for text generation.
type Format string

// The wire formats.
const (
	FormatResponses Format = "responses"
	FormatMessages  Format = "messages"
	FormatChat      Format = "chat"
	FormatGemini    Format = "gemini"
)

// Role is the author of a message.
type Role string

// Message roles. Developer messages are decoded as system.
const (
	RoleSystem    Role = "system"
	RoleUser      Role = "user"
	RoleAssistant Role = "assistant"
)

// Request is a canonical generation request.
type Request struct {
	Model string
	// Items is the conversation in order. System messages stay in place;
	// encoders for formats with one system field join the leading ones and turn
	// later ones into user text.
	Items []Item
	Tools []Tool
	// ToolEcho is the tool list as a Responses client expects to read it back.
	ToolEcho          []json.RawMessage
	ToolChoice        ToolChoice
	ParallelToolCalls *bool
	MaxOutputTokens   *int
	Temperature       *float64
	TopP              *float64
	Stop              []string
	Seed              *int64
	Reasoning         *ReasoningConfig
	Output            *OutputFormat
	Stream            bool
	// StreamUsage is set when a Chat client asked for a usage chunk. The other
	// formats always report usage.
	StreamUsage bool
	// Hints names client fields that were understood but only affect cost or
	// bookkeeping (metadata, service_tier, cache_control). Encoders for another
	// format add to the dropped list whatever they cannot carry.
	Hints []string
}

// Item is one element of a conversation or of a model's output: *Message,
// *Reasoning, *ToolCall or *ToolResult.
type Item interface{ item() }

// Message is text or media from one author.
type Message struct {
	Role  Role
	Parts []Part
}

// Reasoning is a model's thinking. Blob is opaque provider state that makes
// multi-turn tool use work.
type Reasoning struct {
	Text string
	Blob *Blob
}

// ToolCall is a function call requested by the model.
type ToolCall struct {
	ID   string
	Name string
	// Arguments is a JSON object in text form, exactly as the model wrote it.
	Arguments string
}

// ToolResult answers a ToolCall.
type ToolResult struct {
	CallID string
	Parts  []Part
	Error  bool
}

func (*Message) item()    {}
func (*Reasoning) item()  {}
func (*ToolCall) item()   {}
func (*ToolResult) item() {}

// PartKind is the type of a message part.
type PartKind int

// Part kinds.
const (
	PartText PartKind = iota
	PartImage
	PartFile
	PartRefusal
)

// Part is a piece of message content. Text is set for text and refusals. Media
// has either a URL or MediaType with base64 Data.
type Part struct {
	Kind      PartKind
	Text      string
	URL       string
	MediaType string
	Data      string
	Filename  string
}

// Tool is a function the model may call. Hosted tools never reach this form;
// decoders reject them.
type Tool struct {
	Name        string
	Description string
	// Parameters is a JSON schema, or nil for a function without arguments.
	Parameters json.RawMessage
	Strict     *bool
	// Namespace is set when Name was joined from a namespace and a name. Only
	// the client's encoder needs it, to take them apart again.
	Namespace string
	// Custom marks a tool that the client knows as one with free text input.
	// For the provider it is a function with one string parameter.
	Custom bool
}

// ToolChoiceMode says whether the model must call a tool.
type ToolChoiceMode string

// Tool choice modes. The zero value leaves the choice to the provider's default.
const (
	ToolChoiceAuto     ToolChoiceMode = "auto"
	ToolChoiceNone     ToolChoiceMode = "none"
	ToolChoiceRequired ToolChoiceMode = "required"
	ToolChoiceTool     ToolChoiceMode = "tool"
)

// ToolChoice selects how tools are used. Name is set for ToolChoiceTool.
type ToolChoice struct {
	Mode ToolChoiceMode
	Name string
}

// Effort is a provider-neutral reasoning level.
type Effort string

// Reasoning levels.
const (
	EffortNone    Effort = "none"
	EffortMinimal Effort = "minimal"
	EffortLow     Effort = "low"
	EffortMedium  Effort = "medium"
	EffortHigh    Effort = "high"
	EffortXHigh   Effort = "xhigh"
	EffortMax     Effort = "max"
)

// ReasoningConfig asks for thinking, by level or by token budget.
type ReasoningConfig struct {
	Effort       Effort
	BudgetTokens *int
	// IncludeText asks for readable reasoning in the answer.
	IncludeText bool
}

// OutputFormat constrains the answer to JSON. Schema is nil for plain JSON mode.
type OutputFormat struct {
	Name   string
	Schema json.RawMessage
	Strict *bool
}

// StopReason says why generation ended.
type StopReason string

// Stop reasons.
const (
	StopEnd     StopReason = "end"
	StopLength  StopReason = "length"
	StopTool    StopReason = "tool"
	StopFilter  StopReason = "filter"
	StopRefusal StopReason = "refusal"
	// StopSequence means one of Request.Stop was hit.
	StopSequence StopReason = "sequence"
)

// Response is a complete canonical answer.
type Response struct {
	ID    string
	Model string
	// Output holds *Message (assistant), *Reasoning and *ToolCall items.
	Output []Item
	Stop   StopReason
	// Sequence is the stop sequence that was hit, if the provider named it.
	Sequence string
	Usage    Usage
}

// Usage is token usage with cache tokens included in Input.
type Usage struct {
	Input, Output, CacheRead, CacheWrite, Reasoning int64
	// CacheWriteLong is the part of CacheWrite kept for an hour, which Anthropic
	// bills at a higher rate.
	CacheWriteLong int64
}
