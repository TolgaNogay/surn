package server

import (
	"archive/tar"
	"compress/gzip"
	"fmt"
	"strings"
	"testing"
)

func TestAppBackupsRoundTrip(t *testing.T) {
	c, app := newSite(t)
	v := c.send("POST", app+"/volumes", values{"name": "data", "mountPath": "/data"})
	c.wantStatus(v, 201)
	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 201)
	c.wantApp(app, "running", "live")
	running := c.send("POST", app+"/backups", values{"volumeId": v.body["id"]})
	c.wantStatus(running, 409)
	if running.body["error"] != "app_backup_stop_required" {
		t.Fatal(running.raw)
	}
	c.wantStatus(c.do("POST", app+"/stop", "", nil), 204)
	b := c.send("POST", app+"/backups", values{"volumeId": v.body["id"]})
	c.wantStatus(b, 201)
	base := fmt.Sprintf("%s/backups/%v", app, b.body["id"])
	dl := c.do("GET", base+"/download", "", nil)
	c.wantStatus(dl, 200)
	if !strings.Contains(dl.header.Get("Content-Disposition"), ".tar.gz") {
		t.Fatal(dl.header)
	}
	gz, err := gzip.NewReader(strings.NewReader(dl.raw))
	if err != nil {
		t.Fatal(err)
	}
	defer gz.Close()
	h, err := tar.NewReader(gz).Next()
	if err != nil || h.Name != "data.txt" {
		t.Fatalf("archive: %v %v", h, err)
	}
	c.wantField(c.send("POST", base+"/restore", values{"password": "wrong"}), "password")
	c.wantStatus(c.send("POST", base+"/restore", values{"password": password}), 200)
	history := c.do("GET", app+"/backups", "", nil)
	c.wantStatus(history, 200)
	if strings.Count(history.raw, `"volumeId"`) != 2 {
		t.Fatalf("missing safety backup: %s", history.raw)
	}
	c.wantApp(app, "stopped", "live")
	if !strings.Contains(fmt.Sprint(c.docker.Calls()), "restore-volume") {
		t.Fatal("restore never ran")
	}
	// A backup cannot be addressed under another app, including for download/restore/delete.
	other := c.send("POST", "/api/environments/1/apps", values{"name": "other", "repo": "https://github.com/ada/other", "port": 3000})
	c.wantStatus(other, 201)
	otherBase := fmt.Sprintf("/api/apps/%v/backups/%v", other.body["id"], b.body["id"])
	c.wantStatus(c.do("GET", otherBase+"/download", "", nil), 404)
	c.wantStatus(c.send("POST", otherBase+"/restore", values{"password": password}), 404)
	c.wantStatus(c.do("DELETE", otherBase, "", nil), 404)
	c.wantStatus(c.send("POST", fmt.Sprintf("/api/apps/%v/backups", other.body["id"]), values{"volumeId": v.body["id"]}), 404)
	c.wantStatus(c.do("DELETE", base, "", nil), 204)
	c.wantStatus(c.do("GET", base+"/download", "", nil), 404)
}

func TestAppBackupRoutesNeedSession(t *testing.T) {
	c := newClient(t)
	for _, route := range [][2]string{{"GET", "/api/apps/1/backups"}, {"POST", "/api/apps/1/backups"}, {"GET", "/api/apps/1/backups/1/download"}, {"POST", "/api/apps/1/backups/1/restore"}, {"DELETE", "/api/apps/1/backups/1"}} {
		c.wantStatus(c.do(route[0], route[1], "", nil), 401)
	}
}
