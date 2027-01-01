package addons

import "testing"

func TestCatalogAndNames(t *testing.T) {
	for _, id := range []string{"cloudflared", "tailscale", "dozzle", "netdata", "crowdsec"} {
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

func TestLocalPorts(t *testing.T) {
	ports, err := LocalPorts("8001:80,127.0.0.1:9001:90/udp 3000")
	if err != nil || len(ports) != 3 || ports[0] != "127.0.0.1:8001:80" || ports[1] != "127.0.0.1:9001:90/udp" || ports[2] != "127.0.0.1::3000" {
		t.Fatal(ports, err)
	}
	for _, raw := range []string{"0.0.0.0:8001:80", "[::]:8001:80", "99999:80", "80:", "80:80/bad"} {
		if _, err := LocalPorts(raw); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
}

func TestImageWithTag(t *testing.T) {
	for _, tc := range []struct {
		base, tag, want string
	}{
		{"amir20/dozzle:latest", "v8.12.0", "amir20/dozzle:v8.12.0"},
		{"netdata/netdata:stable", "stable", "netdata/netdata:stable"},
		{"crowdsecurity/crowdsec:latest", "", "crowdsecurity/crowdsec:latest"},
	} {
		got, err := ImageWithTag(tc.base, tc.tag)
		if err != nil || got != tc.want {
			t.Fatalf("ImageWithTag(%q, %q) = %q, %v; want %q", tc.base, tc.tag, got, err, tc.want)
		}
	}
	for _, tag := range []string{"latest:bad", "../bad", ""}[:2] {
		if _, err := ImageWithTag("dozzle:latest", tag); err == nil {
			t.Fatalf("accepted invalid tag %q", tag)
		}
	}
}
