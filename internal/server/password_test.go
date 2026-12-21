package server

import (
	"surn/internal/auth"
	"testing"
)

func TestChangePassword(t *testing.T) {
	c := newClient(t)
	c.wantStatus(c.send("POST", "/api/password", values{"password": password}), 401)
	c.register()
	next := "Different2027!"
	change := func(current, new, confirm string) reply {
		return c.send("POST", "/api/password", values{"password": current, "newPassword": new, "passwordConfirm": confirm})
	}
	c.wantField(change("wrong", next, next), "password")
	c.wantField(change(password, "weak", "weak"), "newPassword")
	c.wantField(change(password, next, "different"), "passwordConfirm")
	c.wantStatus(change(password, next, next), 204)
	a, err := c.st.Admin(t.Context())
	if err != nil || !auth.VerifyPassword(a.PasswordHash, next) || auth.VerifyPassword(a.PasswordHash, password) {
		t.Fatal("password not replaced")
	}
	c.wantStatus(c.do("GET", "/api/me", "", nil), 401)
}
