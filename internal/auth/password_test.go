package auth

import (
	"strings"
	"testing"
)

func TestHashAndVerify(t *testing.T) {
	h1, err := HashPassword(goodPassword)
	if err != nil {
		t.Fatal(err)
	}
	h2, _ := HashPassword(goodPassword)
	if h1 == h2 {
		t.Error("two hashes of one password are equal, salt is missing")
	}
	if !strings.HasPrefix(h1, "$argon2id$v=19$m=19456,t=2,p=1$") {
		t.Errorf("hash = %q", h1)
	}
	if !VerifyPassword(h1, goodPassword) {
		t.Error("right password rejected")
	}
	if VerifyPassword(h1, goodPassword+"x") {
		t.Error("wrong password accepted")
	}
	for _, bad := range []string{"", "x", "$argon2id$v=19$m=19456,t=2,p=1$", "$argon2id$v=19$m=19456,t=2,p=1$$"} {
		if VerifyPassword(bad, "") {
			t.Errorf("malformed hash %q accepted", bad)
		}
	}
}

func TestVerifyNormalizesUnicode(t *testing.T) {
	composed, decomposed := "\u015eeker-Pasta-42", "S\u0327eker-Pasta-42"
	h, err := HashPassword(composed)
	if err != nil {
		t.Fatal(err)
	}
	if !VerifyPassword(h, decomposed) {
		t.Error("decomposed form of the same password rejected")
	}
}
