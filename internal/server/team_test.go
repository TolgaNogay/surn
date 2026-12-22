package server

import (
	"fmt"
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
}
