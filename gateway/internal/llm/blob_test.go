package llm

import "testing"

func TestBlob(t *testing.T) {
	t.Parallel()
	in := &Blob{Origin: FormatGemini, Kind: "k", Data: "sig=="}
	out := UnwrapBlob(in.Wrap(), FormatMessages)
	if out == nil || *out != *in {
		t.Fatalf("round trip = %+v, want %+v", out, in)
	}
	if _, ok := out.For(FormatMessages); ok {
		t.Error("a Gemini blob must not be readable as an Anthropic one")
	}
	for _, native := range []string{"EqQBCg", blobPrefix + "not base64!", blobPrefix + "e30"} {
		if got := UnwrapBlob(native, FormatMessages); got.Origin != FormatMessages || got.Data != native {
			t.Errorf("UnwrapBlob(%q) = %+v, want it untouched", native, got)
		}
	}
	if UnwrapBlob("", FormatMessages) != nil {
		t.Error("an empty string is no blob")
	}
}
