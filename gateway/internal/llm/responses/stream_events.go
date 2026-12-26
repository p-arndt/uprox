package responses

// Stream events of the client format. Each embeds header, which the encoder
// fills in when it emits the event.

type header struct {
	Type     string `json:"type"`
	Sequence int    `json:"sequence_number"`
}

func (h *header) set(kind string, sequence int) { h.Type, h.Sequence = kind, sequence }

type event interface {
	set(kind string, sequence int)
}

type responseEvent struct {
	header
	Response wireResponse `json:"response"`
}

type itemEvent struct {
	header
	OutputIndex int      `json:"output_index"`
	Item        wireItem `json:"item"`
}

// itemRef addresses an output item.
type itemRef struct {
	ItemID      string `json:"item_id"`
	OutputIndex int    `json:"output_index"`
}

type contentPartEvent struct {
	header
	itemRef
	ContentIndex int      `json:"content_index"`
	Part         wirePart `json:"part"`
}

type summaryPartEvent struct {
	header
	itemRef
	SummaryIndex int      `json:"summary_index"`
	Part         wirePart `json:"part"`
}

type textDeltaEvent struct {
	header
	itemRef
	ContentIndex int        `json:"content_index"`
	Delta        string     `json:"delta"`
	Logprobs     []struct{} `json:"logprobs"`
}

type textDoneEvent struct {
	header
	itemRef
	ContentIndex int        `json:"content_index"`
	Text         string     `json:"text"`
	Logprobs     []struct{} `json:"logprobs"`
}

type refusalDeltaEvent struct {
	header
	itemRef
	ContentIndex int    `json:"content_index"`
	Delta        string `json:"delta"`
}

type refusalDoneEvent struct {
	header
	itemRef
	ContentIndex int    `json:"content_index"`
	Refusal      string `json:"refusal"`
}

type summaryDeltaEvent struct {
	header
	itemRef
	SummaryIndex int    `json:"summary_index"`
	Delta        string `json:"delta"`
}

type summaryDoneEvent struct {
	header
	itemRef
	SummaryIndex int    `json:"summary_index"`
	Text         string `json:"text"`
}

type argumentsDeltaEvent struct {
	header
	itemRef
	Delta string `json:"delta"`
}

type inputDoneEvent struct {
	header
	itemRef
	Input string `json:"input"`
}

type argumentsDoneEvent struct {
	header
	itemRef
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}
