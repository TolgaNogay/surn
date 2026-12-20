package server

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"
)

// newSite returns a signed-in client with one app.
func newSite(t *testing.T) (c *client, app string) {
	t.Parallel()
	c = newClient(t)
	c.register()
	c.wantStatus(c.post("/api/projects", values{"name": "Blog"}), 201)
	r := c.post("/api/environments/1/apps", webApp)
	c.wantStatus(r, 201)
	return c, fmt.Sprintf("/api/apps/%v", r.body["id"])
}

var webApp = values{"name": "web", "repo": "https://github.com/ada/web", "branch": "main", "domain": "example.com", "port": 3000}

func (c *client) wantApp(app, live, latest string) {
	c.t.Helper()
	var r reply
	for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(2 * time.Millisecond) {
		r = c.do("GET", app, "", nil)
		if r.body["live"] == live && r.body["latest"] == latest {
			return
		}
	}
	c.t.Fatalf("app = %s, want live %q and latest %q", r.raw, live, latest)
}

func TestDeployRoutesNeedSession(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	for _, route := range [][2]string{
		{"GET", "/api/apps/1"}, {"GET", "/api/apps/1/logs"}, {"POST", "/api/apps/1/stop"}, {"POST", "/api/apps/1/start"},
		{"GET", "/api/apps/1/deployments"}, {"POST", "/api/apps/1/deployments"}, {"POST", "/api/apps/1/rollback"},
		{"GET", "/api/apps/1/webhook"}, {"PUT", "/api/apps/1/webhook"},
		{"GET", "/api/apps/1/webhook/secret"}, {"POST", "/api/apps/1/webhook/rotate"},
		{"GET", "/api/deployments/1"}, {"POST", "/api/deployments/1/cancel"},
		{"GET", "/api/deployments"}, {"GET", "/api/server"}, {"GET", "/api/apps/1/variables"}, {"PUT", "/api/apps/1/variables"},
		{"GET", "/api/apps/1/variables/A"}, {"DELETE", "/api/apps/1/variables/A"},
	} {
		if r := c.do(route[0], route[1], "", nil); r.status != 401 {
			t.Errorf("%s %s = %d, want 401", route[0], route[1], r.status)
		}
	}
}

func TestDeployFlow(t *testing.T) {
	c, app := newSite(t)
	c.wantApp(app, "none", "")
	if r := c.do("GET", app, "", nil); r.body["url"] != "https://example.com" || r.body["environmentId"] != 1.0 || r.body["name"] != "web" {
		t.Errorf("app = %s", r.raw)
	}
	for _, path := range []string{"/stop", "/start"} {
		if r := c.do("POST", app+path, "", nil); r.status != 409 || r.body["error"] != "not_deployed" {
			t.Errorf("%s = %d %s", path, r.status, r.raw)
		}
	}
	r := c.do("POST", app+"/deployments", "", nil)
	if r.status != 201 || r.body["status"] != "queued" {
		t.Fatalf("deploy = %d %s", r.status, r.raw)
	}
	deployment := fmt.Sprintf("/api/deployments/%v", r.body["id"])
	c.wantApp(app, "running", "live")

	r = c.do("GET", deployment+"?from=0", "", nil)
	text, _ := r.body["log"].(string)
	if d, _ := r.body["deployment"].(map[string]any); d["status"] != "live" || d["message"] != "Fix it" || !strings.HasSuffix(text, "==> Live\n") {
		t.Errorf("deployment = %s", r.raw)
	}
	if r := c.do("GET", fmt.Sprintf("%s?from=%v", deployment, r.body["next"]), "", nil); r.body["log"] != "" {
		t.Errorf("rest = %s", r.raw)
	}
	if r := c.do("POST", deployment+"/cancel", "", nil); r.status != 409 || r.body["error"] != "deployment_not_active" {
		t.Errorf("cancel = %d %s", r.status, r.raw)
	}
	if r := c.do("GET", app+"/logs", "", nil); r.body["log"] != "app output\n" {
		t.Errorf("logs = %s", r.raw)
	}
	if r := c.do("GET", app+"/deployments", "", nil); r.status != 200 || strings.Count(r.raw, `"id"`) != 1 {
		t.Errorf("deployments = %s", r.raw)
	}
	c.wantStatus(c.do("POST", app+"/stop", "", nil), 204)
	c.wantApp(app, "stopped", "live")
	c.wantStatus(c.do("POST", app+"/start", "", nil), 204)
	if r := c.do("GET", "/api/environments/1/apps", "", nil); !strings.Contains(r.raw, `"live":"running"`) {
		t.Errorf("list = %s", r.raw)
	}
	c.wantStatus(c.send("DELETE", app, values{"password": password}), 204)
	if found, _ := c.docker.Containers(t.Context()); len(found) != 0 {
		t.Errorf("containers = %v", found)
	}
	for _, path := range []string{app, app + "/deployments", app + "/logs", deployment} {
		c.wantStatus(c.do("GET", path, "", nil), 404)
	}
	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 404)
}

func TestDomainChangeReachesTheProxy(t *testing.T) {
	c, app := newSite(t)
	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	moved := values{"name": "web", "repo": "https://github.com/ada/web", "branch": "main", "domain": "new.example.com", "port": 4000}
	c.wantStatus(c.send("PUT", app, moved), 204)
	// The running version still listens on the port it was started with.
	if routes := c.docker.Routes(); len(routes) != 1 || routes[0].Domain != "new.example.com" || routes[0].Port != 3000 {
		t.Errorf("routes = %+v", routes)
	}
}

func TestPanelWorksWithoutDocker(t *testing.T) {
	c, app := newSite(t)
	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	c.docker.SetHook(func(context.Context, string) error { return errors.New("docker is down") })
	c.wantApp(app, "unknown", "live")
	for _, path := range []string{"/stop", "/start"} {
		if r := c.do("POST", app+path, "", nil); r.status != 503 || r.body["error"] != "docker_unavailable" {
			t.Errorf("%s = %d %s", path, r.status, r.raw)
		}
	}
	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "unknown", "failed")
	if r := c.do("GET", app+"/deployments", "", nil); !strings.Contains(r.raw, `"problem":"docker_unavailable"`) {
		t.Errorf("deployments = %s", r.raw)
	}
	c.wantStatus(c.send("DELETE", app, values{"password": password}), 204)
}

func TestMultipleDomains(t *testing.T) {
	c, app := newSite(t)
	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	put := func(items ...values) reply { return c.send("PUT", app+"/domains", values{"domains": items}) }
	c.wantStatus(put(values{"host": "Example.com", "permanent": true}, values{"host": "api.example.com", "port": 8080, "noIndex": true}, values{"host": "www.example.com", "redirect": true}), 204)
	routes := c.docker.Routes()
	if len(routes) != 3 || routes[1].Port != 8080 || !routes[1].NoIndex || routes[2].Redirect != "https://example.com" || !routes[2].Permanent {
		t.Fatalf("routes: %+v", routes)
	}
	c.wantStatus(put(values{"host": "example.com"}, values{"host": "EXAMPLE.com"}), 422)
	c.wantStatus(put(values{"host": "api.example.com", "path": "/docs"}), 204)
	if r := c.do("GET", app, "", nil); r.body["url"] != "https://api.example.com/docs" {
		t.Fatal(r.raw)
	}
	c.wantStatus(c.send("PUT", app+"/domains", values{"domains": []values{}}), 204)
	if len(c.docker.Routes()) != 0 {
		t.Fatal("routes remain")
	}
}

func TestRollbackEndpoint(t *testing.T) {
	c, app := newSite(t)
	first := c.do("POST", app+"/deployments", "", nil)
	c.wantStatus(first, 201)
	c.wantApp(app, "running", "live")

	// Live deployment cannot be rolled back to itself.
	r := c.send("POST", app+"/rollback", values{"deploymentId": first.body["id"]})
	if r.status != 409 || r.body["error"] != "cannot_rollback" {
		t.Fatalf("rollback live = %d %s", r.status, r.raw)
	}

	second := c.do("POST", app+"/deployments", "", nil)
	c.wantStatus(second, 201)
	c.wantApp(app, "running", "live")

	// Wait until the superseded row is committed via deployments list.
	r = c.send("POST", app+"/rollback", values{"deploymentId": first.body["id"]})
	if r.status != 201 || r.body["rollbackFrom"] != first.body["id"] {
		t.Fatalf("rollback = %d %s", r.status, r.raw)
	}
	c.wantApp(app, "running", "live")
	r = c.do("GET", app+"/deployments", "", nil)
	if r.status != 200 || !strings.Contains(r.raw, fmt.Sprintf(`"rollbackFrom":%v`, first.body["id"])) {
		t.Fatalf("deployments missing rollbackFrom: %s", r.raw)
	}
}
