package server

import (
	"fmt"
	"net/http"
	"testing"
)

func TestTeamSettingsAndInvites(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	c.enable()

	res := c.do("GET", "/api/team", "", nil)
	c.wantStatus(res, 200)
	teamMap := res.body["team"].(map[string]any)
	if teamMap["name"] != "Root Team" {
		t.Fatalf("team = %s", res.raw)
	}
	members := res.body["members"].([]any)
	if len(members) != 1 || members[0].(map[string]any)["role"] != "owner" {
		t.Fatalf("members = %s", res.raw)
	}

	upd := c.send("PUT", "/api/team", values{
		"name":            "Core Infra",
		"description":     "Production team",
		"mcpEnabled":      false,
		"buildFallback":   "dedicated",
		"twoFactorPolicy": "required",
		"scanNewServers":  true,
		"scanBlockPolicy": "block",
	})
	c.wantStatus(upd, 200)
	if upd.body["name"] != "Core Infra" || upd.body["twoFactorPolicy"] != "required" || upd.body["scanNewServers"] != true {
		t.Fatalf("updated team = %s", upd.raw)
	}

	c.wantField(c.post("/api/team/invites", values{"email": "bad-email", "role": "member"}), "email")

	inv := c.post("/api/team/invites", values{"email": "dev@example.com", "role": "admin", "scopes": "team:admin, team:read"})
	c.wantStatus(inv, 201)
	invID := int64(inv.body["id"].(float64))
	if inv.body["email"] != "dev@example.com" || inv.body["role"] != "admin" {
		t.Fatalf("invite = %s", inv.raw)
	}

	c.wantStatus(c.do("DELETE", fmt.Sprintf("/api/team/invites/%d", invID), "", nil), 204)

	inv2 := c.post("/api/team/invites", values{"email": "newdev@example.com", "role": "member", "scopes": "team:read"})
	c.wantStatus(inv2, 201)
	token := inv2.body["token"].(string)

	// Unauthenticated visitor can look up and accept the invite.
	guest := &client{t: t, http: &http.Client{}, url: c.url}
	lookup := guest.do("GET", "/api/team/invite?token="+token, "", nil)
	c.wantStatus(lookup, 200)
	if lookup.body["email"] != "newdev@example.com" || lookup.body["teamName"] != "Core Infra" {
		t.Fatalf("lookup = %s", lookup.raw)
	}
	acc := guest.post("/api/team/invite/accept", values{
		"token":           token,
		"name":            "New Dev",
		"username":        "newdev",
		"password":        password,
		"passwordConfirm": password,
	})
	c.wantStatus(acc, 201)
	if acc.body["username"] != "newdev" || acc.body["email"] != "newdev@example.com" {
		t.Fatalf("accept = %s", acc.raw)
	}

	// Token is single-use: second lookup fails.
	c.wantStatus(guest.do("GET", "/api/team/invite?token="+token, "", nil), 403)

	// New member can log in with their chosen password.
	memberClient := &client{t: t, http: &http.Client{}, url: c.url}
	loginRes := memberClient.post("/api/login", values{"login": "newdev", "password": password})
	c.wantStatus(loginRes, 200)
	if loginRes.body["email"] != "newdev@example.com" {
		t.Fatalf("member login = %s", loginRes.raw)
	}
}
