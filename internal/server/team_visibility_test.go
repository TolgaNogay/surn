package server

import (
	"net/http"
	"net/http/cookiejar"
	"testing"
)

func newUnattachedClient(t *testing.T, url string) *client {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	return &client{t: t, http: &http.Client{Jar: jar}, url: url}
}

func TestReadOnlyMemberCannotReadPanelAdminData(t *testing.T) {
	c, _ := newSite(t)

	inv := c.post("/api/team/invites", values{"email": "member@example.com", "role": "member", "scopes": "team:read"})
	c.wantStatus(inv, 201)
	token, _ := inv.body["token"].(string)
	member := newUnattachedClient(t, c.url)
	c.wantStatus(member.post("/api/team/invite/accept", values{
		"token": token, "name": "Member User", "username": "memberuser", "password": password, "passwordConfirm": password,
	}), 201)

	// Read-only resources remain available, but panel administration data is not.
	c.wantStatus(member.do("GET", "/api/projects", "", nil), 200)
	c.wantStatus(member.do("GET", "/api/team", "", nil), 403)
	c.wantStatus(c.do("GET", "/api/team", "", nil), 200)
}
