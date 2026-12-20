package auth

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"crypto/subtle"
	"encoding/base32"
	"encoding/binary"
	"errors"
	"fmt"
	"net/url"
	"time"
)

// Time-based one-time passwords (RFC 6238) with the only settings that every
// authenticator app supports: SHA-1, six digits, 30 seconds.
const (
	totpSecretLen = 20
	totpPeriod    = 30
)

var base32Text = base32.StdEncoding.WithPadding(base32.NoPadding)

// NewTOTPSecret returns a random secret in the form that authenticator apps accept.
func NewTOTPSecret() string {
	raw := make([]byte, totpSecretLen)
	rand.Read(raw) // never fails
	return base32Text.EncodeToString(raw)
}

func DecodeTOTPSecret(secret string) ([]byte, error) {
	raw, err := base32Text.DecodeString(secret)
	if err == nil && len(raw) != totpSecretLen {
		err = errors.New("wrong secret length")
	}
	return raw, err
}

// TOTPURI is what the QR code for an authenticator app holds.
func TOTPURI(secret, username string) string {
	return "otpauth://totp/Surn:" + url.PathEscape(username) + "?secret=" + secret + "&issuer=Surn"
}

// TOTPCode returns the code for one time step, counted in periods since 1970.
func TOTPCode(secret []byte, step int64) string {
	mac := hmac.New(sha1.New, secret)
	binary.Write(mac, binary.BigEndian, step)
	sum := mac.Sum(nil)
	offset := sum[len(sum)-1] & 0xf
	return fmt.Sprintf("%06d", binary.BigEndian.Uint32(sum[offset:])&0x7fffffff%1_000_000)
}

// CheckTOTP returns the time step that code belongs to. It also accepts the
// steps right before and after now, as phone clocks are a little off.
func CheckTOTP(secret []byte, code string, now time.Time) (step int64, ok bool) {
	current := now.Unix() / totpPeriod
	for s := current - 1; s <= current+1; s++ {
		if subtle.ConstantTimeCompare([]byte(TOTPCode(secret, s)), []byte(code)) == 1 {
			step, ok = s, true
		}
	}
	return step, ok
}
