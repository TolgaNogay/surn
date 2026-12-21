package server

import (
	"surn/internal/auth"
	"testing"
)

func TestProfileUpdate(t *testing.T) {
	c := newClient(t)
	c.wantStatus(c.send("PUT", "/api/me", values{}), 401)
	c.register()
	before, err := c.st.Admin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	c.wantField(c.send("PUT", "/api/me", values{"fullName": "", "username": "validname", "email": "valid@example.com"}), "fullName")
	c.wantStatus(c.send("PUT", "/api/me", values{"fullName": " New Name ", "username": "New_User", "email": "New@Example.com"}), 200)
	after, err := c.st.Admin(t.Context())
	if err != nil || after.FullName != "New Name" || after.Username != "new_user" || after.Email != "new@example.com" || after.PasswordHash != before.PasswordHash || after.AvatarID != before.AvatarID {
		t.Fatal("incorrect profile update")
	}
	if !auth.VerifyPassword(after.PasswordHash, password) {
		t.Fatal("password changed")
	}
	c.wantStatus(c.do("GET", "/api/me", "", nil), 200)
}
