package server

import (
	"bytes"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"surn/internal/auth"
)

func (c *client) secret() string {
	c.t.Helper()
	r := c.do("POST", "/api/2fa/setup", "", nil)
	c.wantStatus(r, 200)
	secret, _ := r.body["secret"].(string)
	if uri, _ := r.body["uri"].(string); secret == "" || !strings.HasPrefix(uri, "otpauth://totp/Surn:ada?") || !strings.Contains(uri, secret) {
		c.t.Fatalf("setup = %s", r.raw)
	}
	return secret
}

// totp returns the code that is shown now, or steps*30 seconds later.
func (c *client) totp(secret string, steps int64) string {
	c.t.Helper()
	raw, err := auth.DecodeTOTPSecret(secret)
	if err != nil {
		c.t.Fatal(err)
	}
	return auth.TOTPCode(raw, time.Now().Unix()/30+steps)
}

func (c *client) enable() (secret string, recovery []string) {
	c.t.Helper()
	secret = c.secret()
	r := c.post("/api/2fa/enable", map[string]string{"secret": secret, "password": password, "code": c.totp(secret, 0)})
	c.wantStatus(r, 200)
	codes, _ := r.body["recoveryCodes"].([]any)
	if len(codes) != 10 {
		c.t.Fatalf("enable = %s", r.raw)
	}
	for _, code := range codes {
		recovery = append(recovery, code.(string))
	}
	return secret, recovery
}

func (c *client) loginCode(code string) reply {
	c.t.Helper()
	c.http.Jar, _ = cookiejar.New(nil)
	return c.post("/api/login", map[string]string{"login": "ada", "password": password, "code": code})
}

func (c *client) wantTwoFactor(enabled bool, codes float64) {
	c.t.Helper()
	r := c.do("GET", "/api/2fa", "", nil)
	if r.body["enabled"] != enabled || r.body["recoveryCodes"] != codes {
		c.t.Errorf("2fa = %s, want enabled=%v codes=%v", r.raw, enabled, codes)
	}
}

func TestTwoFactorNeedsSession(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	c.http.Jar = nil
	c.wantStatus(c.do("GET", "/api/2fa", "", nil), 401)
	for _, path := range []string{"setup", "enable", "disable"} {
		c.wantStatus(c.post("/api/2fa/"+path, map[string]string{"password": password}), 401)
	}
}

func TestTwoFactorLogin(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	c.wantTwoFactor(false, 0)
	secret, _ := c.enable()
	c.wantTwoFactor(true, 10)

	r := c.loginCode("")
	c.wantStatus(r, 401)
	if r.body["codeNeeded"] != true || len(r.cookies) != 0 {
		t.Errorf("login without code = %s, cookies %v", r.raw, r.cookies)
	}
	// A wrong password must not reveal that the second step exists.
	r = c.post("/api/login", login("ada", "nope"))
	if r.status != 401 || r.body["codeNeeded"] != nil {
		t.Errorf("wrong password = %d %s", r.status, r.raw)
	}
	for name, code := range map[string]string{"wrong": "abc", "used to enable": c.totp(secret, -1)} {
		r := c.loginCode(code)
		c.wantStatus(r, 401)
		if r.body["codeNeeded"] != true || len(r.cookies) != 0 {
			t.Errorf("%s code = %s", name, r.raw)
		}
	}
	next := c.totp(secret, 1)
	c.wantStatus(c.loginCode(next[:3]+" "+next[3:]), 200)
	c.wantStatus(c.do("GET", "/api/me", "", nil), 200)
	c.wantStatus(c.loginCode(next), 401)
}

func TestRecoveryCodeLogin(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	_, recovery := c.enable()
	// Must work even when the key that protects the TOTP secret is gone.
	if err := os.Remove(filepath.Join(c.dir, "secret.key")); err != nil {
		t.Fatal(err)
	}
	c.wantStatus(c.loginCode(strings.ToLower(recovery[3])), 200)
	c.wantTwoFactor(true, 9)
	c.wantStatus(c.loginCode(recovery[3]), 401)
}

func TestEnableTwoFactorRejects(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	secret := c.secret()
	for name, tc := range map[string]struct {
		password, code, field string
	}{
		"password": {"nope", c.totp(secret, 0), "password"},
		"code":     {password, "abc", "code"},
	} {
		r := c.post("/api/2fa/enable", map[string]string{"secret": secret, "password": tc.password, "code": tc.code})
		fields, _ := r.body["fields"].(map[string]any)
		if r.status != 422 || len(fields) != 1 || fields[tc.field] == nil {
			t.Errorf("%s: %d %s", name, r.status, r.raw)
		}
	}
	c.wantStatus(c.post("/api/2fa/enable", map[string]string{"secret": "AAAA", "password": password, "code": "123456"}), 400)
	c.wantTwoFactor(false, 0)

	c.enable()
	again := c.secretless()
	c.wantStatus(again, 409)
}

// secretless tries to replace the secret while two-factor login is already on.
func (c *client) secretless() reply {
	c.t.Helper()
	secret := auth.NewTOTPSecret()
	return c.post("/api/2fa/enable", map[string]string{"secret": secret, "password": password, "code": c.totp(secret, 0)})
}

func TestDisableTwoFactor(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	secret, _ := c.enable()
	disable := func(pass, code string) reply {
		return c.post("/api/2fa/disable", map[string]string{"password": pass, "code": code})
	}
	for _, r := range []reply{disable("nope", c.totp(secret, 1)), disable(password, ""), disable(password, "abc")} {
		c.wantStatus(r, 422)
	}
	c.wantTwoFactor(true, 10)
	c.wantStatus(disable(password, c.totp(secret, 1)), 204)
	c.wantTwoFactor(false, 0)
	c.wantStatus(c.loginCode(""), 200)
}

// Someone who knows the password must not be able to guess codes from many addresses.
func TestCodeGuessesAreLimitedAcrossClients(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	secret, _ := c.enable()
	s := newServer(c.st, c.deploys, c.dir, time.Second)
	for range 10 {
		s.codes.Fail(codeKey)
	}
	c.serve(s)
	c.wantStatus(c.loginCode(""), 401)
	c.wantStatus(c.loginCode(c.totp(secret, 1)), 429)
}

func TestPasswordGuessesInSettingsAreLimited(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	secret := c.secret()
	try := func(pass string) reply {
		return c.post("/api/2fa/enable", map[string]string{"secret": secret, "password": pass, "code": c.totp(secret, 0)})
	}
	for range 10 {
		c.wantStatus(try("nope"), 422)
	}
	c.wantStatus(try(password), 429)
}

func TestTOTPSecretIsStoredEncrypted(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	secret, recovery := c.enable()
	raw, _ := auth.DecodeTOTPSecret(secret)
	for _, name := range []string{"surn.db", "surn.db-wal"} {
		data, err := os.ReadFile(filepath.Join(c.dir, name))
		if err != nil {
			t.Fatal(err)
		}
		for _, plain := range []string{secret, string(raw), recovery[0], strings.ReplaceAll(recovery[0], "-", "")} {
			if bytes.Contains(data, []byte(plain)) {
				t.Errorf("%s holds a usable secret", name)
			}
		}
	}
}
