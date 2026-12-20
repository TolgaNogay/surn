package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"strings"
)

// NewRecoveryCodes returns single-use codes for when the phone is not at hand.
func NewRecoveryCodes() []string {
	codes := make([]string, 10)
	for i := range codes {
		raw := make([]byte, 10)
		rand.Read(raw) // never fails
		text := base32Text.EncodeToString(raw)
		codes[i] = text[:4] + "-" + text[4:8] + "-" + text[8:12] + "-" + text[12:]
	}
	return codes
}

// HashRecoveryCode ignores case, spaces and dashes. A fast hash is enough,
// because the codes are 80 random bits and not something a person chose.
func HashRecoveryCode(code string) []byte {
	code = strings.NewReplacer(" ", "", "-", "").Replace(strings.ToUpper(code))
	sum := sha256.Sum256([]byte(code))
	return sum[:]
}
