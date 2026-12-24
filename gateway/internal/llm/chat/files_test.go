package chat

import (
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/llm"
)

func TestEncodeRequestNamesFiles(t *testing.T) {
	t.Parallel()
	body, _, err := Codec{}.EncodeRequest(&llm.Request{Model: "m", Items: []llm.Item{
		&llm.Message{Role: llm.RoleUser, Parts: []llm.Part{{Kind: llm.PartFile, MediaType: "application/pdf", Data: "QQ=="}}},
	}})
	if err != nil {
		t.Fatal(err)
	}
	assertJSON(t, body, `{"model":"m","messages":[{"role":"user","content":[
	  {"type":"file","file":{"file_data":"data:application/pdf;base64,QQ==","filename":"document.pdf"}}]}]}`)
}

func TestFinishReasonForStopSequence(t *testing.T) {
	t.Parallel()
	if got := finishReason(llm.StopSequence, false); got != "stop" {
		t.Errorf("finish_reason = %q", got)
	}
}
