package secretbox_test

import (
	"encoding/base64"
	"strings"
	"testing"

	"github.com/p-arndt/uprox/gateway/internal/secretbox"
)

// Key bytes 0..31. The vectors were produced with node's crypto module
// (aes-256-gcm, iv of 12 times 0x01 and 0x02), as the console encrypts.
const (
	testKey     = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8="
	nodeSealed  = "AQEBAQEBAQEBAQEB.SVPrReeTqASGjSGPDkwdyw==.BKjIQQ32HEuiMQRsdxV/G3c="
	nodeEmpty   = "AgICAgICAgICAgIC.RWxrBB58GE7gJ1iWQaKtlg==."
	nodeMessage = "sk-test-vector-ü"
)

func newBox(t testing.TB) *secretbox.Box {
	t.Helper()
	box, err := secretbox.New(testKey)
	if err != nil {
		t.Fatal(err)
	}
	return box
}

func TestOpenNodeVectors(t *testing.T) {
	t.Parallel()
	box := newBox(t)
	for sealed, want := range map[string]string{nodeSealed: nodeMessage, nodeEmpty: ""} {
		if got, err := box.Open(sealed); err != nil || got != want {
			t.Errorf("Open = %q, %v", got, err)
		}
	}
}

func TestSealRoundTrip(t *testing.T) {
	t.Parallel()
	box := newBox(t)
	for _, plain := range []string{"", "u:p", nodeMessage} {
		a, errA := box.Seal(plain)
		b, errB := box.Seal(plain)
		if errA != nil || errB != nil || a == b {
			t.Fatalf("Seal: %v %v, iv reused: %v", errA, errB, a == b)
		}
		if got, err := box.Open(a); err != nil || got != plain {
			t.Errorf("Open = %q, %v", got, err)
		}
	}
}

func TestOpenRejects(t *testing.T) {
	t.Parallel()
	box := newBox(t)
	parts := strings.Split(nodeSealed, ".")
	shortTag := base64.StdEncoding.EncodeToString(make([]byte, 4))
	for _, sealed := range []string{
		"", "a.b", "a.b.c.d", "..", "!.!.!",
		parts[0] + "." + shortTag + "." + parts[2],
		shortTag + "." + parts[1] + "." + parts[2],
		parts[0] + "." + parts[1] + ".AAAA",
	} {
		if _, err := box.Open(sealed); err == nil {
			t.Errorf("Open(%q) succeeded", sealed)
		}
	}
}

func TestNewRejectsBadKeys(t *testing.T) {
	t.Parallel()
	for _, key := range []string{"", "not base64!", base64.StdEncoding.EncodeToString(make([]byte, 16))} {
		if _, err := secretbox.New(key); err == nil {
			t.Errorf("New(%q) succeeded", key)
		}
	}
}

func FuzzOpen(f *testing.F) {
	f.Add(nodeSealed)
	f.Add(nodeEmpty)
	f.Add("..")
	box := newBox(f)
	f.Fuzz(func(t *testing.T, sealed string) {
		plain, err := box.Open(sealed)
		if err != nil && plain != "" {
			t.Error("plaintext returned with an error")
		}
	})
}
