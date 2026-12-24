package addons

import "testing"

func TestCatalogAndNames(t *testing.T) {
	for _, id := range []string{"cloudflared", "tailscale", "watchtower", "dozzle", "netdata", "crowdsec"} {
		if _, ok := Find(id); !ok {
			t.Fatalf("expected %s in catalog", id)
		}
	}
	if _, ok := Find("unknown"); ok {
		t.Fatal("unexpected unknown addon")
	}
	if got := ContainerName("surn-abc", "cloudflared"); got != "surn-abc-addon-cloudflared" {
		t.Fatalf("unexpected container name %q", got)
	}
}
