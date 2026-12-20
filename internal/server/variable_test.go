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

func TestVariableConfigBuildSecretsAndReplace(t *testing.T) {
	c, app := newSite(t)
	c.wantStatus(c.send("PUT", app+"/variables-config", values{
		"order":           "created",
		"buildSecrets":    "secrets",
		"includeDefaults": true,
		"logValues":       "hide",
	}), 204)
	c.wantStatus(c.send("PUT", app+"/variables-replace", values{
		"variables": []values{
			{"name": "Z_BUILD", "value": "topsecret", "buildtime": true, "runtime": false, "literal": true},
			{"name": "A_RUN", "value": "runsecret", "buildtime": false, "runtime": true},
		},
	}), 204)

	if r := c.do("GET", app+"/variables", "", nil); r.raw != `["Z_BUILD","A_RUN"]`+"\n" {
		t.Errorf("created order = %s", r.raw)
	}
	if r := c.do("GET", app+"/variables-config", "", nil); r.status != 200 || !strings.Contains(r.raw, `"buildSecrets":"secrets"`) || strings.Contains(r.raw, "topsecret") {
		t.Errorf("config leaked or wrong = %d %s", r.status, r.raw)
	}
	if r := c.do("GET", app+"/variables-export", "", nil); r.status != 200 || !strings.Contains(r.raw, "topsecret") {
		t.Errorf("export = %d %s", r.status, r.raw)
	}

	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	built := c.docker.Built()
	if !built.UseSecrets || built.Env["Z_BUILD"] != "topsecret" || built.Env["SURN_APP_NAME"] != "web" {
		t.Errorf("built = %+v", built)
	}
	if _, hasRunInBuild := built.Env["A_RUN"]; hasRunInBuild {
		t.Errorf("runtime-only variable leaked to build: %+v", built)
	}
	started := c.docker.Started()
	if started.Env["A_RUN"] != "runsecret" || started.Env["SURN_APP_NAME"] != "web" {
		t.Errorf("started = %+v", started)
	}
	if _, hasBuildInRun := started.Env["Z_BUILD"]; hasBuildInRun {
		t.Errorf("build-only variable leaked to runtime: %+v", started)
	}
}

func TestDomainPathRejectsWhitespaceAndControlChars(t *testing.T) {
	c, app := newSite(t)
	for _, bad := range []string{"/api bad", "/api\x00", "/api\x7f", "/api\\x", "/api\nx", "/api\tx"} {
		c.wantField(c.send("PUT", app+"/domains", values{
			"domains": []values{{"host": "example.com", "path": bad}},
		}), "path")
	}
	c.wantStatus(c.send("PUT", app+"/domains", values{
		"domains": []values{{"host": "example.com", "path": "/api/v1?ok=1#top"}},
	}), 204)
}
