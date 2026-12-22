package server

import (
	"strings"
	"testing"
	"time"
)

func TestPasskeyCeremoniesAreBoundAndSingleUse(t *testing.T) {
	c := newClient(t)
	c.url = strings.Replace(c.url, "127.0.0.1", "localhost", 1)
	c.wantStatus(c.do("GET", "/api/passkeys", "", nil), 401)
	c.wantStatus(c.send("POST", "/api/passkeys/register/begin", values{"name": "Laptop", "password": password}), 401)
	c.register()
	c.wantField(c.send("POST", "/api/passkeys/register/begin", values{"name": "Laptop", "password": "wrong"}), "password")
	begin := c.send("POST", "/api/passkeys/register/begin", values{"name": "Laptop", "password": password})
	c.wantStatus(begin, 200)
	if !strings.Contains(begin.raw, `"residentKey":"required"`) || !strings.Contains(begin.raw, `"userVerification":"required"`) {
		t.Fatal(begin.raw)
	}
	// Empty/malformed responses cannot create a credential; consuming a challenge
	// on failure also prevents replaying the same ceremony.
	c.wantStatus(c.send("POST", "/api/passkeys/register/finish", values{}), 422)
	c.wantStatus(c.send("POST", "/api/passkeys/register/finish", values{}), 401)
	keys, err := c.st.Passkeys(t.Context())
	if err != nil || len(keys) != 0 {
		t.Fatal(keys, err)
	}
	c.wantStatus(c.do("POST", "/api/passkeys/login/begin", "", nil), 200)
	c.wantStatus(c.send("POST", "/api/passkeys/login/finish", values{}), 401)
	c.wantStatus(c.send("POST", "/api/passkeys/login/finish", values{}), 401)
	// A fresh registration ceremony belongs to the authenticated session which
	// confirmed the password, not to a different session of the same account.
	c.wantStatus(c.send("POST", "/api/passkeys/register/begin", values{"name": "Laptop", "password": password}), 200)
	c.wantStatus(c.send("POST", "/api/login", values{"login": "ada", "password": password}), 200)
	c.wantStatus(c.send("POST", "/api/passkeys/register/finish", values{}), 401)
}

func TestDisabledPasskeysAndSecureOrigin(t *testing.T) {
	c := newClient(t)
	c.register()
	advanced, err := c.st.AdvancedSettings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	advanced.Passkeys = "disabled"
	if _, err := c.st.SaveAdvancedSettings(t.Context(), advanced, time.Now()); err != nil {
		t.Fatal(err)
	}
	c.wantStatus(c.do("POST", "/api/passkeys/login/begin", "", nil), 409)
	if status := c.do("GET", "/api/passkeys/status", "", nil); status.raw != "{\"available\":false}\n" {
		t.Fatal(status.raw)
	}
	advanced.Passkeys = "enabled"
	if _, err := c.st.SaveAdvancedSettings(t.Context(), advanced, time.Now()); err != nil {
		t.Fatal(err)
	}
	general, err := c.st.GeneralSettings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	general.PanelURL = "http://panel.example.com"
	if _, err := c.st.SaveGeneralSettings(t.Context(), general, time.Now()); err != nil {
		t.Fatal(err)
	}
	c.wantStatus(c.do("POST", "/api/passkeys/login/begin", "", nil), 409)
}
