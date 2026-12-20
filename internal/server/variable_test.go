package server

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestVariables(t *testing.T) {
	c, app := newSite(t)
	set := func(list ...values) reply { return c.send("PUT", app+"/variables", values{"variables": list}) }
	if r := c.do("GET", app+"/variables", "", nil); r.status != 200 || r.raw != "[]\n" {
		t.Errorf("none = %d %s", r.status, r.raw)
	}
	c.wantStatus(set(values{"name": " DATABASE_URL ", "value": "postgres://gizli"}, values{"name": "A", "value": ""}), 204)
	if r := c.do("GET", app+"/variables", "", nil); r.raw != `["A","DATABASE_URL"]`+"\n" {
		t.Errorf("names = %s", r.raw)
	}
	if r := c.do("GET", app+"/variables/DATABASE_URL", "", nil); r.body["value"] != "postgres://gizli" {
		t.Errorf("value = %s", r.raw)
	}
	c.wantField(set(values{"name": "B", "value": "1"}, values{"name": "1B", "value": "1"}), "name")
	if r := c.do("GET", app+"/variables/B", "", nil); r.status != 404 {
		t.Errorf("half of a list was saved: %s", r.raw)
	}
	for _, name := range []string{"surn.db", "surn.db-wal"} {
		data, _ := os.ReadFile(filepath.Join(c.dir, name))
		if bytes.Contains(data, []byte("gizli")) {
			t.Errorf("%s holds the plain value", name)
		}
	}

	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	if spec := c.docker.Started(); spec.Env["DATABASE_URL"] != "postgres://gizli" || len(spec.Env) != 2 || spec.Alias != "web.production" {
		t.Errorf("started with %+v", spec)
	}
	c.wantStatus(c.do("DELETE", app+"/variables/A", "", nil), 204)
	c.wantStatus(c.do("DELETE", app+"/variables/A", "", nil), 404)
	c.wantStatus(c.do("GET", "/api/apps/99/variables", "", nil), 404)
}

func TestOverviewRoutes(t *testing.T) {
	c, app := newSite(t)
	if r := c.do("GET", "/api/deployments", "", nil); r.raw != "[]\n" {
		t.Errorf("none = %s", r.raw)
	}
	c.do("POST", app+"/deployments", "", nil)
	if r := c.do("GET", "/api/deployments", "", nil); !strings.Contains(r.raw, `"app":"web","project":"Blog","environment":"production"`) {
		t.Errorf("recent = %s", r.raw)
	}
	if r := c.do("GET", "/api/server", "", nil); r.body["docker"] != true {
		t.Errorf("server = %s", r.raw)
	}
	if r := c.do("GET", app, "", nil); r.body["internal"] != "web.production" || r.body["description"] != "" {
		t.Errorf("app = %s", r.raw)
	}
}
