package server

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"net/http"
	"strings"
	"testing"
	"time"
)

func testJPEG(t *testing.T, side int) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, side, side))
	for y := 0; y < side; y++ {
		for x := 0; x < side; x++ {
			img.Set(x, y, color.RGBA{R: 48, G: 118, B: 111, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return buf.String()
}

func TestProjectIconLifecycle(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	c.serve(s)

	proj := c.post("/api/projects", values{"name": "Wicorns", "description": "Media"})
	c.wantStatus(proj, 201)
	id := proj.body["id"]

	c.wantStatus(c.do("GET", fmt.Sprintf("/api/projects/%v/icon", id), "", nil), 404)

	up := c.do("PUT", fmt.Sprintf("/api/projects/%v/icon", id), testJPEG(t, 128), map[string]string{"Content-Type": "image/jpeg"})
	c.wantStatus(up, 200)
	iconID, _ := up.body["icon"].(string)
	if iconID == "" {
		t.Fatalf("expected non-empty icon id: %s", up.raw)
	}

	got := c.do("GET", fmt.Sprintf("/api/projects/%v/icon", id), "", nil)
	c.wantStatus(got, 200)
	if !strings.HasPrefix(got.raw, "\xff\xd8\xff") {
		t.Fatalf("expected jpeg header in icon response")
	}

	list := c.do("GET", "/api/projects", "", nil)
	c.wantStatus(list, 200)
	var projects []map[string]any
	if err := json.Unmarshal([]byte(list.raw), &projects); err != nil {
		t.Fatal(err)
	}
	if len(projects) != 2 || projects[1]["icon"] != iconID {
		t.Fatalf("expected project list icon %q, got %s", iconID, list.raw)
	}

	c.wantStatus(c.do("DELETE", fmt.Sprintf("/api/projects/%v/icon", id), "", nil), 204)
	c.wantStatus(c.do("GET", fmt.Sprintf("/api/projects/%v/icon", id), "", nil), 404)
}

func TestCheckDomainDNSRecords(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	s.ipDetector = func(context.Context) (string, string) {
		return "212.64.201.55", ""
	}
	s.dnsLookup = func(_ context.Context, host string) ([]string, error) {
		switch host {
		case "wicorns.com":
			return []string{"212.64.201.55"}, nil
		case "www.wicorns.com":
			return []string{"1.2.3.4"}, nil
		default:
			return nil, nil
		}
	}
	c.serve(s)

	proj := c.post("/api/projects", values{"name": "DNS Site", "description": ""})
	c.wantStatus(proj, 201)
	envID := proj.body["environments"].([]any)[0].(map[string]any)["id"]
	appRes := c.post(fmt.Sprintf("/api/environments/%v/apps", envID), values{
		"name": "web", "repo": "https://github.com/ada/web", "branch": "main", "port": 3000,
	})
	c.wantStatus(appRes, 201)
	appID := appRes.body["id"]

	res := c.do("GET", fmt.Sprintf("/api/apps/%v/dns/check?host=wicorns.com", appID), "", nil)
	c.wantStatus(res, 200)
	if res.body["serverIp"] != "212.64.201.55" {
		t.Fatalf("unexpected serverIp: %s", res.raw)
	}
	recs := res.body["records"].([]any)
	if len(recs) != 2 {
		t.Fatalf("expected 2 records (apex + www), got %d", len(recs))
	}
	r0 := recs[0].(map[string]any)
	r1 := recs[1].(map[string]any)
	if r0["type"] != "A" || r0["host"] != "wicorns.com" || r0["status"] != "verified" {
		t.Fatalf("unexpected apex record: %#v", r0)
	}
	if r1["type"] != "A" || r1["host"] != "www.wicorns.com" || r1["status"] != "rejected" {
		t.Fatalf("unexpected www record: %#v", r1)
	}

	unres := c.do("GET", fmt.Sprintf("/api/apps/%v/dns/check?host=missing.example.org", appID), "", nil)
	c.wantStatus(unres, 200)
	mrecs := unres.body["records"].([]any)
	if mrecs[0].(map[string]any)["status"] != "unverified" || mrecs[1].(map[string]any)["status"] != "unverified" {
		t.Fatalf("expected unverified statuses: %s", unres.raw)
	}

	s.dnsLookup = func(_ context.Context, host string) ([]string, error) {
		if strings.Contains(host, "127.0.0.1.sslip.io") {
			return []string{"127.0.0.1"}, nil
		}
		if strings.Contains(host, "1.2.3.4.sslip.io") {
			return []string{"1.2.3.4"}, nil
		}
		return nil, nil
	}
	devOK := c.do("GET", fmt.Sprintf("/api/apps/%v/dns/check?host=app1.127.0.0.1.sslip.io", appID), "", nil)
	c.wantStatus(devOK, 200)
	devRecs := devOK.body["records"].([]any)
	if devRecs[0].(map[string]any)["status"] != "verified" || devRecs[1].(map[string]any)["status"] != "verified" {
		t.Fatalf("expected local sslip.io verified even when public IP differs: %s", devOK.raw)
	}
	devForeign := c.do("GET", fmt.Sprintf("/api/apps/%v/dns/check?host=app1.1.2.3.4.sslip.io", appID), "", nil)
	c.wantStatus(devForeign, 200)
	foreignRecs := devForeign.body["records"].([]any)
	if foreignRecs[0].(map[string]any)["status"] != "rejected" {
		t.Fatalf("expected foreign sslip.io rejected: %s", devForeign.raw)
	}

	bad := c.do("GET", fmt.Sprintf("/api/apps/%v/dns/check?host=not%%20valid", appID), "", nil)
	c.wantStatus(bad, 422)
	_ = http.StatusOK
}

func TestServerSettingsAndValidation(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	c.serve(s)

	r := c.do("GET", "/api/servers", "", nil)
	c.wantStatus(r, 200)
	if r.body["name"] != "localhost" || r.body["sshUser"] != "root" || r.body["sshPort"] != 22.0 {
		t.Fatalf("unexpected server defaults: %s", r.raw)
	}

	addr := c.do("GET", "/api/servers/address", "", nil)
	c.wantStatus(addr, 200)
	if addr.body["address"] != "127.0.0.1" {
		t.Fatalf("unexpected default address: %s", addr.raw)
	}

	saved := c.send("PUT", "/api/servers", values{
		"name":           "prod-eu-1",
		"description":    "Primary host",
		"address":        "212.64.201.55",
		"sshUser":        "deploy",
		"sshPort":        2222,
		"timeoutSec":     20,
		"timezone":       "Europe/Istanbul",
		"wildcardDomain": "https://apps.example.com",
	})
	c.wantStatus(saved, 200)
	if saved.body["name"] != "prod-eu-1" || saved.body["sshPort"] != 2222.0 {
		t.Fatalf("unexpected saved server: %s", saved.raw)
	}

	addr2 := c.do("GET", "/api/servers/address", "", nil)
	c.wantStatus(addr2, 200)
	if addr2.body["address"] != "212.64.201.55" {
		t.Fatalf("unexpected saved address: %s", addr2.raw)
	}

	det := c.send("POST", "/api/servers/details", nil)
	c.wantStatus(det, 200)
	if det.body["details"] == nil {
		t.Fatalf("expected details object: %s", det.raw)
	}
}

func TestCloudflareProxyIPDetection(t *testing.T) {
	if !isCloudflareProxyIP("188.114.97.2") || !isCloudflareProxyIP("104.21.10.5") {
		t.Fatal("expected Cloudflare proxy IPv4s to be detected")
	}
	if isCloudflareProxyIP("62.210.90.50") || isCloudflareProxyIP("not-an-ip") {
		t.Fatal("unexpected Cloudflare proxy detection for origin/invalid IP")
	}
}
