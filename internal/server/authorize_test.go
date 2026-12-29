package server

import (
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"strings"
	"testing"
)

// API key scopes and team member roles must limit what a valid session can do.
func TestScopedKeysAndMemberRolesAreLimited(t *testing.T) {
	c, app := newSite(t)
	anon := &http.Client{}

	adv := c.do("GET", "/api/settings/advanced", "", nil)
	c.wantStatus(adv, 200)
	adv.body["apiAccess"] = "enabled"
	c.wantStatus(c.send("PUT", "/api/settings/advanced", adv.body), 200)

	bearer := func(scope string) map[string]string {
		res := c.send("POST", "/api/api-keys", values{"name": "key-" + scope, "scopes": scope, "expiresInDays": 30})
		c.wantStatus(res, 201)
		token, _ := res.body["token"].(string)
		return map[string]string{"Authorization": "Bearer " + token}
	}
	read, write, deploy, admin := bearer("read"), bearer("write"), bearer("deploy"), bearer("admin")

	bearerDo := func(method, path string, body any, header map[string]string) reply {
		t.Helper()
		raw, _ := json.Marshal(body)
		req, err := http.NewRequest(method, c.url+path, strings.NewReader(string(raw)))
		if err != nil {
			t.Fatal(err)
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		for k, v := range header {
			req.Header.Set(k, v)
		}
		resp, err := anon.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		return reply{status: resp.StatusCode}
	}

	c.wantStatus(bearerDo("GET", "/api/projects", nil, read), 200)
	c.wantStatus(bearerDo("POST", "/api/projects", values{"name": "ByRead"}, read), 403)

	c.wantStatus(bearerDo("POST", "/api/projects", values{"name": "ByWrite"}, write), 201)
	c.wantStatus(bearerDo("PUT", "/api/team", values{"name": "Hijack"}, write), 403)

	c.wantStatus(bearerDo("POST", app+"/deployments", nil, deploy), 201)
	c.wantStatus(bearerDo("POST", "/api/projects", values{"name": "ByDeploy"}, deploy), 403)

	c.wantStatus(bearerDo("POST", "/api/projects", values{"name": "ByAdminKey"}, admin), 201)
	c.wantStatus(bearerDo("PUT", "/api/team", values{"name": "Renamed"}, admin), 200)

	// A member invited with the default member scopes can read, not write.
	inv := c.post("/api/team/invites", values{"email": "member@example.com", "role": "member", "scopes": "team:read"})
	c.wantStatus(inv, 201)
	token, _ := inv.body["token"].(string)
	jar, _ := cookiejar.New(nil)
	member := &client{t: t, http: &http.Client{Jar: jar}, url: c.url}
	c.wantStatus(member.post("/api/team/invite/accept", values{
		"token": token, "name": "Member User", "username": "memberuser", "password": password, "passwordConfirm": password,
	}), 201)
	c.wantStatus(member.do("GET", "/api/projects", "", nil), 200)
	c.wantStatus(member.post("/api/projects", values{"name": "ByMember"}), 403)
}
