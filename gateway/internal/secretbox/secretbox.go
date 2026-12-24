// Package secretbox seals provider keys with AES-256-GCM in the format the
// console writes: iv.authTag.ciphertext, each standard base64.
package secretbox

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
)

const (
	keySize = 32
	ivSize  = 12
	tagSize = 16
)

// The errors carry no cause, so that no key or secret material can end up in them.
var (
	errKey       = errors.New("encryption key must be base64 of 32 bytes")
	errMalformed = errors.New("malformed sealed value")
	errDecrypt   = errors.New("sealed value cannot be decrypted")
)

// Box seals and opens secrets with one key. It is safe for concurrent use.
type Box struct{ aead cipher.AEAD }

// New builds a Box from the shared ENCRYPTION_KEY.
func New(base64Key string) (*Box, error) {
	// the console's decoder also takes unpadded keys
	key, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(strings.TrimSpace(base64Key), "="))
	if err != nil || len(key) != keySize {
		return nil, errKey
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, fmt.Errorf("new cipher: %w", err)
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, fmt.Errorf("new gcm: %w", err)
	}
	return &Box{aead: aead}, nil
}

// Open decrypts a sealed value and fails if it was altered.
func (b *Box) Open(sealed string) (string, error) {
	parts := strings.Split(sealed, ".")
	if len(parts) != 3 {
		return "", errMalformed
	}
	var raw [3][]byte
	for i, part := range parts {
		decoded, err := base64.StdEncoding.DecodeString(part)
		if err != nil {
			return "", errMalformed
		}
		raw[i] = decoded
	}
	iv, tag, data := raw[0], raw[1], raw[2]
	// the sizes are fixed: GCM panics on a wrong iv and a short tag is forgeable
	if len(iv) != ivSize || len(tag) != tagSize {
		return "", errMalformed
	}
	plain, err := b.aead.Open(nil, iv, append(data, tag...), nil)
	if err != nil {
		return "", errDecrypt
	}
	return string(plain), nil
}

// Seal encrypts a secret under a fresh random iv.
func (b *Box) Seal(plain string) (string, error) {
	iv := make([]byte, ivSize)
	if _, err := rand.Read(iv); err != nil {
		return "", fmt.Errorf("generate iv: %w", err)
	}
	out := b.aead.Seal(nil, iv, []byte(plain), nil)
	data, tag := out[:len(out)-tagSize], out[len(out)-tagSize:]
	enc := base64.StdEncoding.EncodeToString
	return enc(iv) + "." + enc(tag) + "." + enc(data), nil
}
