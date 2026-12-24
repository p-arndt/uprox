package responses

import (
	"bytes"
	"encoding/json"

	"github.com/p-arndt/uprox/gateway/internal/apierr"
	"github.com/p-arndt/uprox/gateway/internal/llm"
	"github.com/p-arndt/uprox/gateway/internal/sse"
)

type upstreamEvent struct {
	Type        string            `json:"type"`
	OutputIndex int               `json:"output_index"`
	Delta       string            `json:"delta"`
	Arguments   string            `json:"arguments"`
	Item        *upstreamItem     `json:"item"`
	Part        *upstreamPart     `json:"part"`
	Response    *upstreamResponse `json:"response"`
	// The "error" event carries its fields at the top level or nested.
	Code    string     `json:"code"`
	Message string     `json:"message"`
	Error   *wireError `json:"error"`
}

// streamDecoder follows the one output item that is open at a time, which is
// how this format orders its events.
type streamDecoder struct {
	started bool
	done    bool

	open  bool
	index int           // output_index of the open block
	kind  llm.BlockKind // of the open block
	sent  bool          // the open block has had a delta

	calledTool, refused bool
}

// NewStreamDecoder returns a decoder of response.* events.
func (Codec) NewStreamDecoder() llm.StreamDecoder { return &streamDecoder{} }

// Decode translates one provider event.
func (d *streamDecoder) Decode(ev sse.Event) ([]llm.Event, error) {
	data := bytes.TrimSpace(ev.Data)
	if d.done || len(data) == 0 || string(data) == "[DONE]" {
		return nil, nil
	}
	var in upstreamEvent
	if err := json.Unmarshal(data, &in); err != nil {
		return nil, apierr.Wrap(apierr.UpstreamUnavailable, err, "The provider sent an unreadable stream event")
	}
	if in.Type == "" {
		in.Type = ev.Name
	}
	switch in.Type {
	case "response.created", "response.in_progress":
		return d.start(in.Response), nil
	case "response.completed", "response.incomplete":
		return d.finish(in.Response), nil
	case "response.failed", "error":
		return d.fail(&in), nil
	}
	return d.block(&in)
}

func (d *streamDecoder) start(r *upstreamResponse) []llm.Event {
	if d.started {
		return nil
	}
	d.started = true
	start := llm.Start{}
	if r != nil {
		start.ID, start.Model = r.ID, r.Model
	}
	return []llm.Event{start}
}

func (d *streamDecoder) finish(r *upstreamResponse) []llm.Event {
	if r == nil {
		r = &upstreamResponse{}
	}
	out := append(d.start(r), d.end(nil)...)
	d.done = true
	return append(out, llm.Finish{Stop: r.stop(d.calledTool, d.refused), Usage: decodeUsage(r.Usage)})
}

func (d *streamDecoder) fail(in *upstreamEvent) []llm.Event {
	d.done = true
	failure := llm.StreamError{Type: in.Code, Message: in.Message}
	e := in.Error
	if in.Response != nil && in.Response.Error != nil {
		e = in.Response.Error
	}
	if e != nil {
		failure.Type, failure.Message = e.Code, e.Message
	}
	if failure.Type == "" {
		failure.Type = "server_error"
	}
	return append(d.start(in.Response), failure)
}

// Close reports a stream that ended without a final event.
func (d *streamDecoder) Close() ([]llm.Event, error) {
	if d.done {
		return nil, nil
	}
	return nil, apierr.New(apierr.UpstreamUnavailable, "The provider stream ended early")
}
