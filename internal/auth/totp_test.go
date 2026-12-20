package auth

import (
	"net/url"
	"testing"
	"time"
)

// Vectors from RFC 6238, appendix B, cut to six digits.
func TestTOTPVectors(t *testing.T) {
	secret := []byte("12345678901234567890")
	for unix, code := range map[int64]string{
		59: "287082", 1111111109: "081804", 1111111111: "050471",
		1234567890: "005924", 2000000000: "279037", 20000000000: "353130",
	} {
		step, ok := CheckTOTP(secret, code, time.Unix(unix, 0))
		if !ok || step != unix/30 {
			t.Errorf("CheckTOTP(%s at %d) = %d, %v", code, unix, step, ok)
		}
	}
}

func TestTOTPWindow(t *testing.T) {
	secret := []byte("12345678901234567890")
	const step = 41152263 // 1234567890 / 30
	for shift, want := range map[int64]bool{-60: false, -30: true, 0: true, 30: true, 60: false} {
		got, ok := CheckTOTP(secret, "005924", time.Unix(1234567890+shift, 0))
		if ok != want || ok && got != step {
			t.Errorf("clock off by %ds: %d, %v, want ok=%v", shift, got, ok, want)
		}
	}
	for _, code := range []string{"", "5924", "0005924", "00592a", "005925"} {
		if _, ok := CheckTOTP(secret, code, time.Unix(1234567890, 0)); ok {
			t.Errorf("code %q accepted", code)
		}
	}
}

func TestTOTPSecretText(t *testing.T) {
	a, b := NewTOTPSecret(), NewTOTPSecret()
	if a == b {
		t.Fatal("two secrets are equal")
	}
	if raw, err := DecodeTOTPSecret(a); err != nil || len(raw) != 20 {
		t.Errorf("decode: %d bytes, %v", len(raw), err)
	}
	for _, bad := range []string{"", "AAAA", "not base32!", a + "AAAAAAAA"} {
		if _, err := DecodeTOTPSecret(bad); err == nil {
			t.Errorf("secret %q accepted", bad)
		}
	}
	u, err := url.Parse(TOTPURI(a, "ada lovelace"))
	if err != nil {
		t.Fatal(err)
	}
	q := u.Query()
	if u.Scheme != "otpauth" || u.Host != "totp" || u.Path != "/Surn:ada lovelace" || q.Get("secret") != a || q.Get("issuer") != "Surn" {
		t.Errorf("uri = %s", u)
	}
}
