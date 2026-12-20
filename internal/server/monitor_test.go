package server

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"surn/internal/monitor"
	"surn/internal/store"
	"testing"
	"time"
)

func TestMonitoring(t *testing.T) {
	c := newClient(t)
	for _, path := range []string{"/api/monitoring/resources", "/api/monitoring/logs?source=system"} {
		c.wantStatus(c.do("GET", path, "", nil), 401)
	}
	c.register()
	now := time.Now().Unix()
	for _, at := range []int64{now - 8*86400, now - 60, now} {
		if err := c.st.SaveSample(t.Context(), store.Sample{At: at, CPU: 50, Rx: -1}); err != nil {
			t.Fatal(err)
		}
	}
	points, err := c.st.Samples(t.Context(), 0, 10)
	if err != nil || len(points) != 2 || points[0].Rx != -1 {
		t.Fatalf("%v %v", points, err)
	}
	r := c.do("GET", "/api/monitoring/resources?span=900", "", nil)
	c.wantStatus(r, 200)
	if len(r.body["history"].([]any)) != 2 {
		t.Fatal(r.raw)
	}
	monitor.System.Write([]byte("test event"))
	r = c.do("GET", "/api/monitoring/logs?source=system", "", nil)
	c.wantStatus(r, 200)
	if len(r.body["rows"].([]any)) == 0 {
		t.Fatal(r.raw)
	}
	c.wantStatus(c.do("GET", "/api/monitoring/logs?source=invalid", "", nil), 400)
}

func TestMonitoringLogsRedactsSecrets(t *testing.T) {
	c, app := newSite(t)
	c.wantStatus(c.send("PUT", app+"/variables", values{
		"variables": []values{{"name": "API_SECRET", "value": "super-secret-value"}},
	}), 204)
	r := c.do("POST", app+"/deployments", "", nil)
	c.wantStatus(r, 201)
	c.wantApp(app, "running", "live")
	depID := int64(r.body["id"].(float64))
	logPath := filepath.Join(c.dir, "logs", fmt.Sprintf("%d.log", depID))
	if err := os.WriteFile(logPath, []byte("leaking super-secret-value here\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	got := c.do("GET", "/api/monitoring/logs?source=build", "", nil)
	c.wantStatus(got, 200)
	if strings.Contains(got.raw, "super-secret-value") || !strings.Contains(got.raw, "••••••••") {
		t.Fatalf("build logs did not redact secret: %s", got.raw)
	}

	c.wantStatus(c.send("PUT", app+"/variables-config", values{
		"order": "name", "buildSecrets": "args", "includeDefaults": false, "logValues": "show",
	}), 204)
	shown := c.do("GET", "/api/monitoring/logs?source=build", "", nil)
	c.wantStatus(shown, 200)
	if !strings.Contains(shown.raw, "super-secret-value") {
		t.Fatalf("build logs stayed redacted with logValues=show: %s", shown.raw)
	}
}
