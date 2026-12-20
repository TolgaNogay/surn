package auth

import (
	"bytes"
	"regexp"
	"strings"
	"testing"
)

func TestRecoveryCodes(t *testing.T) {
	codes := NewRecoveryCodes()
	if len(codes) != 10 {
		t.Fatalf("%d codes, want 10", len(codes))
	}
	shape := regexp.MustCompile(`^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$`)
	seen := map[string]bool{}
	for _, c := range codes {
		if !shape.MatchString(c) || seen[c] {
			t.Errorf("bad or repeated code %q", c)
		}
		seen[c] = true
	}
	typed := " " + strings.ToLower(strings.ReplaceAll(codes[0], "-", " ")) + " "
	if !bytes.Equal(HashRecoveryCode(typed), HashRecoveryCode(codes[0])) {
		t.Error("case, spaces and dashes should not matter")
	}
	if bytes.Equal(HashRecoveryCode(codes[0]), HashRecoveryCode(codes[1])) {
		t.Error("different codes have the same hash")
	}
}
