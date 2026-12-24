package containers

import "testing"

func TestParseDockerPSAndValidTarget(t *testing.T) {
	raw := `{"ID":"abcdef1234567890","Names":"/surn-web","Image":"nginx:latest","State":"running","Status":"Up 2 hours (healthy)","Ports":"0.0.0.0:80->80/tcp","CreatedAt":"2026-12-24"}
{"ID":"1234567890abcdef","Names":"surn-mail","Image":"stalwartlabs/stalwart:v0.12.2","State":"exited","Status":"Exited (0) 5 minutes ago","Ports":"","CreatedAt":"2026-12-24"}`

	items, err := ParseDockerPS(raw)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("expected 2 items, got %d", len(items))
	}
	if items[0].ID != "abcdef123456" || items[0].Name != "surn-web" || items[0].State != "running" {
		t.Fatalf("unexpected first item: %+v", items[0])
	}
	if items[1].Name != "surn-mail" || items[1].State != "exited" {
		t.Fatalf("unexpected second item: %+v", items[1])
	}
	if !ValidTarget("surn-mail") || ValidTarget("../bad") || ValidTarget("") {
		t.Fatalf("ValidTarget check failed")
	}
}
