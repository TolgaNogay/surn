package server

import (
	"encoding/json"
	"fmt"
	"testing"
)

func (c *client) send(method, path string, v any) reply {
	c.t.Helper()
	data, _ := json.Marshal(v)
	return c.do(method, path, string(data), nil)
}

func (c *client) wantField(r reply, field string) {
	c.t.Helper()
	fields, _ := r.body["fields"].(map[string]any)
	if r.status != 422 || len(fields) != 1 || fields[field] == nil {
		c.t.Errorf("status %d, body %s, want only field %q", r.status, r.raw, field)
	}
}

type values map[string]any

func TestProjectRoutesNeedSession(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	for _, route := range [][2]string{
		{"GET", "/api/projects"}, {"POST", "/api/projects"}, {"PUT", "/api/projects/1"}, {"DELETE", "/api/projects/1"},
		{"POST", "/api/projects/1/environments"}, {"PUT", "/api/environments/1"}, {"DELETE", "/api/environments/1"},
		{"GET", "/api/environments/1/apps"}, {"POST", "/api/environments/1/apps"}, {"PUT", "/api/apps/1"}, {"DELETE", "/api/apps/1"},
	} {
		if r := c.do(route[0], route[1], "", nil); r.status != 401 {
			t.Errorf("%s %s = %d, want 401", route[0], route[1], r.status)
		}
	}
}

func TestProjectFlow(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	if r := c.do("GET", "/api/projects", "", nil); r.status != 200 || r.raw != "[]\n" {
		t.Errorf("no projects = %d %q", r.status, r.raw)
	}
	c.wantField(c.post("/api/projects", values{"name": " "}), "name")
	r := c.post("/api/projects", values{"name": " Blog ", "description": "yazılar"})
	c.wantStatus(r, 201)
	c.wantField(c.post("/api/projects", values{"name": "Blog"}), "name")
	id := r.body["id"]
	env := r.body["environments"].([]any)[0].(map[string]any)
	if r.body["name"] != "Blog" || r.body["resources"] != 0.0 || env["name"] != "production" {
		t.Errorf("project = %s", r.raw)
	}
	c.wantStatus(c.send("PUT", fmt.Sprintf("/api/projects/%v", id), values{"name": "Yazılar"}), 204)

	environments := fmt.Sprintf("/api/projects/%v/environments", id)
	c.wantField(c.post(environments, values{"name": "a b"}), "name")
	staging := c.post(environments, values{"name": "staging"})
	c.wantStatus(staging, 201)
	stagingPath := fmt.Sprintf("/api/environments/%v", staging.body["id"])
	c.wantField(c.send("PUT", stagingPath, values{"name": "production"}), "name")
	c.wantStatus(c.send("PUT", stagingPath, values{"name": "test"}), 204)

	apps := stagingPath + "/apps"
	web := values{"name": "web", "repo": "https://github.com/ada/web", "branch": "main", "domain": "example.com", "port": 3000}
	r = c.post(apps, web)
	c.wantStatus(r, 201)
	if r.body["name"] != "web" || r.body["port"] != 3000.0 || r.body["id"] == nil {
		t.Errorf("app = %s", r.raw)
	}
	app := fmt.Sprintf("/api/apps/%v", r.body["id"])
	web["name"] = "api"
	c.wantField(c.post(apps, web), "domain")
	web["repo"] = "file:///etc"
	c.wantField(c.send("PUT", app, web), "repo")
	web["repo"] = "https://github.com/ada/api"
	c.wantStatus(c.send("PUT", app, web), 204)

	c.wantStatus(c.send("DELETE", stagingPath, values{"password": password}), 409)
	c.wantField(c.send("DELETE", fmt.Sprintf("/api/projects/%v", id), values{"password": "wrong"}), "password")
	c.wantStatus(c.send("DELETE", fmt.Sprintf("/api/projects/%v", id), values{"password": password}), 409)
	c.wantField(c.send("DELETE", app, values{"password": "wrong"}), "password")
	c.wantStatus(c.send("DELETE", app, values{"password": password}), 204)
	c.wantStatus(c.send("DELETE", stagingPath, values{"password": password}), 204)
	c.wantStatus(c.send("DELETE", fmt.Sprintf("/api/environments/%v", env["id"]), values{"password": password}), 409)
	c.wantStatus(c.send("DELETE", fmt.Sprintf("/api/projects/%v", id), values{"password": password}), 204)
	for _, path := range []string{"/api/environments/99/apps", "/api/environments/x/apps"} {
		c.wantStatus(c.do("GET", path, "", nil), 404)
	}
}
