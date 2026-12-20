// Package auth holds the registration rules, password hashing, the one-time
// setup code and the login attempt limiter.
package auth

import (
	"net/mail"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

const (
	minPassword = 12
	maxPassword = 128
)

var usernamePattern = regexp.MustCompile(`^[a-z][a-z0-9_-]{2,31}$`)

type Registration struct {
	FullName        string `json:"fullName"`
	Username        string `json:"username"`
	Email           string `json:"email"`
	Password        string `json:"password"`
	PasswordConfirm string `json:"passwordConfirm"`
}

// Validate returns the cleaned form and the problems found, keyed by JSON field name.
func (r Registration) Validate() (clean Registration, fields map[string]string) {
	r.FullName = strings.TrimSpace(r.FullName)
	r.Username = strings.ToLower(strings.TrimSpace(r.Username))
	r.Email = strings.ToLower(strings.TrimSpace(r.Email))

	fields = CheckPassword(r.Password, r.PasswordConfirm)
	if n := utf8.RuneCountInString(r.FullName); n == 0 {
		fields["fullName"] = "Ad soyad gerekli"
	} else if n > 100 || strings.ContainsFunc(r.FullName, unicode.IsControl) {
		fields["fullName"] = "Ad soyad en çok 100 karakter olabilir"
	}
	if !usernamePattern.MatchString(r.Username) {
		fields["username"] = "3-32 karakter olmalı, harfle başlamalı; yalnızca a-z, 0-9, - ve _ kullanılabilir"
	}
	if !validEmail(r.Email) {
		fields["email"] = "Geçerli bir e-posta adresi yaz"
	}
	return r, fields
}

func validEmail(s string) bool {
	addr, err := mail.ParseAddress(s)
	if err != nil || addr.Address != s || len(s) > 254 {
		return false
	}
	domain := s[strings.LastIndex(s, "@")+1:]
	return strings.Contains(domain, ".")
}

// CheckPassword reports problems under the keys password and passwordConfirm.
func CheckPassword(password, confirm string) map[string]string {
	fields := map[string]string{}
	if len(failedRules(password)) > 0 {
		fields["password"] = "Şifre en az 12 karakter olmalı; büyük harf, küçük harf, rakam ve özel işaret içermeli"
	} else if utf8.RuneCountInString(norm.NFC.String(password)) > maxPassword {
		fields["password"] = "Şifre en çok 128 karakter olabilir"
	}
	if password != confirm {
		fields["passwordConfirm"] = "Şifreler aynı değil"
	}
	return fields
}

// failedRules must agree with failedRules in web/lib/password.ts.
// testdata/password_cases.json checks both.
func failedRules(password string) []string {
	password = norm.NFC.String(password)
	special := func(r rune) bool {
		return !unicode.In(r, unicode.L, unicode.N, unicode.M) && !unicode.IsSpace(r)
	}
	failed := []string{}
	for _, rule := range []struct {
		name string
		ok   bool
	}{
		{"length", utf8.RuneCountInString(password) >= minPassword},
		{"upper", strings.ContainsFunc(password, unicode.IsUpper)},
		{"lower", strings.ContainsFunc(password, unicode.IsLower)},
		{"digit", strings.ContainsFunc(password, unicode.IsDigit)},
		{"special", strings.ContainsFunc(password, special)},
	} {
		if !rule.ok {
			failed = append(failed, rule.name)
		}
	}
	return failed
}
