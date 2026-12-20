package server

import (
	"fmt"
	"strings"
	"testing"
)

func TestVolumesHealthAndLimits(t *testing.T) {
	c, app := newSite(t)

	// Invalid mount path rejected.
	c.wantField(c.send("POST", app+"/volumes", values{"name": "db", "mountPath": "/etc"}), "mountPath")

	// Add persistent volume.
	v := c.send("POST", app+"/volumes", values{"name": "data", "mountPath": "/var/lib/data/"})
	c.wantStatus(v, 201)
	if v.body["mountPath"] != "/var/lib/data" {
		t.Fatalf("volume = %s", v.raw)
	}

	// Duplicate mount path rejected.
	c.wantField(c.send("POST", app+"/volumes", values{"name": "other", "mountPath": "/var/lib/data"}), "mountPath")

	// Update health check and resource limits.
	c.wantStatus(c.send("PUT", app+"/health", values{"healthPath": "/healthz", "healthTimeout": 30}), 204)
	c.wantStatus(c.send("PUT", app+"/limits", values{"memoryMb": 512, "cpus": 1.5, "pidsLimit": 256}), 204)

	// Deploy and verify Docker spec receives mount & limits.
	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 201)
	c.wantApp(app, "running", "live")
	started := c.docker.Started()
	if len(started.Mounts) != 1 || started.Mounts[0].Target != "/var/lib/data" || started.MemoryMB != 512 || started.CPUs != 1.5 || started.PidsLimit != 256 {
		t.Fatalf("unexpected docker spec: %+v", started)
	}

	// Delete volume cleanly.
	volID := fmt.Sprintf("%v", v.body["id"])
	c.wantStatus(c.do("DELETE", app+"/volumes/"+volID, "", nil), 204)
}

func TestAppInspectUsageAndFiles(t *testing.T) {
	c, app := newSite(t)
	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 201)
	c.wantApp(app, "running", "live")

	u := c.do("GET", app+"/usage", "", nil)
	c.wantStatus(u, 200)
	if u.body["appId"] == nil {
		t.Fatalf("usage = %s", u.raw)
	}

	f := c.do("GET", app+"/files?path=/app", "", nil)
	c.wantStatus(f, 200)
	if !strings.Contains(f.raw, `"app.txt"`) {
		t.Fatalf("files = %s", f.raw)
	}

	dl := c.do("GET", app+"/files/download?path=/app/app.txt", "", nil)
	if dl.status != 200 || dl.raw != "hello" || !strings.Contains(dl.header.Get("Content-Disposition"), "app.txt") {
		t.Fatalf("download = %d %s %v", dl.status, dl.raw, dl.header)
	}
}

func TestSharedVariablesAndSSHKeys(t *testing.T) {
	c, app := newSite(t)

	// Global & project shared variables merge under app variables.
	c.wantStatus(c.send("PUT", "/api/variables/global", values{
		"variables": []values{
			{"name": "SHARED", "value": "from-global", "runtime": true},
			{"name": "OVERRIDE_ME", "value": "global-val", "runtime": true},
		},
	}), 204)
	c.wantStatus(c.send("PUT", "/api/projects/1/variables", values{
		"variables": []values{
			{"name": "PROJ_VAR", "value": "from-project", "runtime": true},
			{"name": "OVERRIDE_ME", "value": "project-val", "runtime": true},
		},
	}), 204)
	c.wantStatus(c.send("PUT", app+"/variables", values{
		"variables": []values{{"name": "OVERRIDE_ME", "value": "app-val", "runtime": true}},
	}), 204)

	// SSH key generation + assignment to app.
	k := c.send("POST", "/api/ssh-keys", values{"name": "github-deploy"})
	c.wantStatus(k, 201)
	pub, _ := k.body["publicKey"].(string)
	if !strings.HasPrefix(pub, "ssh-ed25519 ") {
		t.Fatalf("unexpected pub key: %s", k.raw)
	}
	keyID := k.body["id"]

	c.wantStatus(c.send("PUT", app, values{
		"name": "web", "repo": "git@github.com:ada/private.git", "branch": "main", "domain": "example.com", "port": 3000, "sshKeyId": keyID,
	}), 204)

	// Cannot delete SSH key while an app uses it.
	r := c.do("DELETE", fmt.Sprintf("/api/ssh-keys/%v", keyID), "", nil)
	if r.status != 409 || r.body["error"] != "ssh_key_in_use" {
		t.Fatalf("delete in-use key = %d %s", r.status, r.raw)
	}

	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 201)
	c.wantApp(app, "running", "live")
	started := c.docker.Started()
	if started.Env["SHARED"] != "from-global" || started.Env["PROJ_VAR"] != "from-project" || started.Env["OVERRIDE_ME"] != "app-val" {
		t.Fatalf("merged runtime env wrong: %+v", started.Env)
	}
	if !strings.Contains(fmt.Sprint(c.docker.Calls()), "checkout-ssh git@github.com:ada/private.git main") {
		t.Fatalf("expected SSH checkout, calls = %v", c.docker.Calls())
	}

	// Switch back to HTTPS and delete SSH key cleanly.
	c.wantStatus(c.send("PUT", app, values{
		"name": "web", "repo": "https://github.com/ada/web", "branch": "main", "domain": "example.com", "port": 3000, "sshKeyId": 0,
	}), 204)
	c.wantStatus(c.do("DELETE", fmt.Sprintf("/api/ssh-keys/%v", keyID), "", nil), 204)
}

func TestSessionsAndAuditLog(t *testing.T) {
	c, _ := newSite(t)
	s := c.do("GET", "/api/sessions", "", nil)
	c.wantStatus(s, 200)
	if !strings.Contains(s.raw, `"current":true`) {
		t.Fatalf("sessions = %s", s.raw)
	}

	// Second login creates a second active session.
	other := newClient(t)
	other.url = c.url
	c.wantStatus(other.send("POST", "/api/login", values{"login": "ada", "password": password}), 200)

	// Revoke all other sessions with password check.
	c.wantField(c.send("POST", "/api/sessions/revoke-others", values{"password": "wrong"}), "password")
	c.wantStatus(c.send("POST", "/api/sessions/revoke-others", values{"password": password}), 204)

	if r := other.do("GET", "/api/me", "", nil); r.status != 401 {
		t.Fatalf("revoked other session = %d, want 401", r.status)
	}
	c.wantStatus(c.do("GET", "/api/me", "", nil), 200)

	audit := c.do("GET", "/api/audit", "", nil)
	c.wantStatus(audit, 200)
	if !strings.Contains(audit.raw, `"session.revoke_others"`) {
		t.Fatalf("audit logs = %s", audit.raw)
	}
}
