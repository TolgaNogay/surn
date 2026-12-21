package server

import (
	"fmt"
	"testing"
)

func TestCatalogAndTemplateProvisioning(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	cat := c.do("GET", "/api/resources/catalog", "", nil)
	c.wantStatus(cat, 200)
	items, _ := cat.body["items"].([]any)
	if len(items) < 35 {
		t.Fatalf("catalog items = %d, want rich list", len(items))
	}

	p := c.post("/api/projects", values{"name": "Services", "description": ""})
	c.wantStatus(p, 201)
	envID := int64(p.body["environments"].([]any)[0].(map[string]any)["id"].(float64))
	appsURL := fmt.Sprintf("/api/environments/%d/apps", envID)

	// 1. WordPress 1-click compose service
	wp := c.post(appsURL, values{
		"templateId": "wordpress",
		"name":       "my-wp",
		"domain":     "blog.example.com",
	})
	c.wantStatus(wp, 201)
	if wp.body["kind"] != "service" || wp.body["sourceType"] != "compose" || wp.body["port"] != 80.0 {
		t.Fatalf("wordpress = %s", wp.raw)
	}
	wpID := int64(wp.body["id"].(float64))
	vars := c.do("GET", fmt.Sprintf("/api/apps/%d/variables", wpID), "", nil)
	c.wantStatus(vars, 200)

	// 2. PostgreSQL database with auto-created volume and tcp healthMode
	pg := c.post(appsURL, values{
		"templateId": "postgresql",
		"name":       "main-db",
	})
	c.wantStatus(pg, 201)
	if pg.body["kind"] != "database" || pg.body["sourceType"] != "image" || pg.body["healthMode"] != "tcp" || pg.body["port"] != 5432.0 {
		t.Fatalf("postgres = %s", pg.raw)
	}
	pgID := int64(pg.body["id"].(float64))
	vols := c.do("GET", fmt.Sprintf("/api/apps/%d/volumes", pgID), "", nil)
	c.wantStatus(vols, 200)
	if vols.raw == "[]\n" {
		t.Fatalf("expected auto-provisioned volume for postgresql, got %s", vols.raw)
	}

	// 3. WireGuard Easy provisions bcrypt PASSWORD_HASH instead of forbidden PASSWORD
	wg := c.post(appsURL, values{
		"templateId": "wg-easy",
		"name":       "my-vpn",
		"domain":     "vpn.example.com",
	})
	c.wantStatus(wg, 201)
	wgID := int64(wg.body["id"].(float64))
	wgVars := c.do("GET", fmt.Sprintf("/api/apps/%d/variables-export", wgID), "", nil)
	c.wantStatus(wgVars, 200)
	exported := wgVars.body["variables"].([]any)
	found := map[string]string{}
	for _, item := range exported {
		m := item.(map[string]any)
		k, _ := m["Name"].(string)
		if k == "" {
			k, _ = m["name"].(string)
		}
		v, _ := m["Value"].(string)
		if v == "" {
			v, _ = m["value"].(string)
		}
		found[k] = v
	}
	if found["PASSWORD"] != "" {
		t.Fatalf("wg-easy must not set PASSWORD: %+v", found)
	}
	if len(found["WG_ADMIN_PASSWORD"]) == 0 || len(found["PASSWORD_HASH"]) < 20 {
		t.Fatalf("wg-easy expected generated WG_ADMIN_PASSWORD + bcrypt PASSWORD_HASH: %+v", found)
	}

	// 4. Unknown templateId rejected with 422
	c.wantField(c.post(appsURL, values{"templateId": "unknown-template", "name": "oops"}), "templateId")
}
