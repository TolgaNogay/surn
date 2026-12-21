package server

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
)

func TestAPIKeysLifecycleAndBearerAuth(t *testing.T) {
	c, _ := newSite(t)
	anon := &http.Client{}

	// Invalid scope rejected.
	c.wantField(c.send("POST", "/api/api-keys", values{"name": "ci", "scopes": "root"}), "scopes")

	// Create API key.
	res := c.send("POST", "/api/api-keys", values{
		"name":          "ci-deploy",
		"scopes":        "deploy",
		"expiresInDays": 30,
	})
	c.wantStatus(res, 201)
	token, _ := res.body["token"].(string)
	if !strings.HasPrefix(token, "surn_") || len(token) < 20 {
		t.Fatalf("unexpected token: %s", res.raw)
	}
	keyObj, _ := res.body["key"].(map[string]any)
	if keyObj["prefix"] != token[:12] || keyObj["scopes"] != "deploy" {
		t.Fatalf("unexpected key metadata: %s", res.raw)
	}
	keyID := fmt.Sprintf("%v", keyObj["id"])

	// List API keys (apiAccess defaults to false).
	list := c.do("GET", "/api/api-keys", "", nil)
	c.wantStatus(list, 200)
	if list.body["apiAccess"] != false {
		t.Fatalf("expected apiAccess=false, got %s", list.raw)
	}

	// Bearer auth is rejected while apiAccess is disabled.
	doBearer := func() int {
		req, err := http.NewRequest(http.MethodGet, c.url+"/api/projects", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		resp, err := anon.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	if code := doBearer(); code != http.StatusUnauthorized {
		t.Fatalf("expected 401 when apiAccess disabled, got %d", code)
	}

	// Enable apiAccess in advanced settings.
	adv := c.do("GET", "/api/settings/advanced", "", nil)
	c.wantStatus(adv, 200)
	adv.body["apiAccess"] = "enabled"
	c.wantStatus(c.send("PUT", "/api/settings/advanced", adv.body), 200)

	// Bearer auth now succeeds and updates lastUsedAt.
	if code := doBearer(); code != http.StatusOK {
		t.Fatalf("expected 200 when apiAccess enabled, got %d", code)
	}

	listAfter := c.do("GET", "/api/api-keys", "", nil)
	c.wantStatus(listAfter, 200)
	keysSlice, _ := listAfter.body["keys"].([]any)
	if len(keysSlice) != 1 {
		t.Fatalf("expected 1 key, got %s", listAfter.raw)
	}
	firstKey, _ := keysSlice[0].(map[string]any)
	if lastUsed, _ := firstKey["lastUsedAt"].(float64); lastUsed <= 0 {
		t.Fatalf("expected lastUsedAt > 0 after bearer auth, got %s", listAfter.raw)
	}

	// Delete key and verify bearer auth is revoked.
	c.wantStatus(c.do("DELETE", "/api/api-keys/"+keyID, "", nil), 204)
	if code := doBearer(); code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after key deletion, got %d", code)
	}
}
