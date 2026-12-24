package llm

// Event is one step of a streamed answer. A stream is: one Start, then blocks,
// then one Finish. Blocks never overlap: each BlockStart is closed by a BlockEnd
// before the next one starts. Decoders for providers that interleave tool calls
// buffer the later calls until the open block ends.
type Event interface{ event() }

// Start opens the answer.
type Start struct {
	ID    string
	Model string
	// Usage holds what is known up front; the figures in Finish are final.
	Usage Usage
}

// BlockKind is the type of an output block.
type BlockKind int

// Block kinds.
const (
	BlockText BlockKind = iota
	BlockRefusal
	BlockReasoning
	BlockToolCall
)

// BlockStart opens an output block. CallID and Name are set for tool calls.
type BlockStart struct {
	Kind   BlockKind
	CallID string
	Name   string
}

// Delta appends to the open block: text, reasoning text or argument JSON.
type Delta struct{ Text string }

// BlockEnd closes the open block. Blob is set for reasoning blocks that carry
// provider state.
type BlockEnd struct{ Blob *Blob }

// Finish ends the answer.
type Finish struct {
	Stop StopReason
	// Sequence is the stop sequence that was hit, if the provider named it.
	Sequence string
	Usage    Usage
}

// StreamError is a failure the provider reported inside the stream.
type StreamError struct {
	Type    string
	Message string
}

func (Start) event()       {}
func (BlockStart) event()  {}
func (Delta) event()       {}
func (BlockEnd) event()    {}
func (Finish) event()      {}
func (StreamError) event() {}
