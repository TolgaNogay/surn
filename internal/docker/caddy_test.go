package docker

import (
	"strings"
	"testing"
)

func TestCaddyfile(t *testing.T) {
	c := &Caddy{Docker: &Docker{Prefix: "surn-ab"}, HTTPPort: 80, HTTPSPort: 443}
	got := c.render([]Route{{Domain: "blog.com", Deployment: 7, Project: 1, Port: 3000}, {Domain: "a.localhost", Deployment: 2, Project: 1, Port: 80}})
	want := `# Written by Surn, changes are lost.
{
	admin localhost:2019
}

http://a.localhost {
	log {
		output stdout
		format json
	}
	reverse_proxy surn-ab-2:80
}

blog.com {
	log {
		output stdout
		format json
	}
	reverse_proxy surn-ab-7:3000
}
`
	if got != want {
		t.Errorf("got:\n%s", got)
	}
}

func TestCaddyfileIncludesPanelRoute(t *testing.T) {
	c := &Caddy{Docker: &Docker{Prefix: "surn-ab"}, PanelDomain: "panel.example.com", PanelUpstream: "host.docker.internal:8000", HTTPPort: 80, HTTPSPort: 443}
	got := c.render(nil)
	if !strings.Contains(got, "panel.example.com") || !strings.Contains(got, "reverse_proxy host.docker.internal:8000") {
		t.Fatalf("panel route missing from Caddyfile:\n%s", got)
	}
}

func TestSiteURL(t *testing.T) {
	usual := &Caddy{HTTPPort: 80, HTTPSPort: 443}
	other := &Caddy{HTTPPort: 8080, HTTPSPort: 8443}
	for _, tc := range []struct {
		c            *Caddy
		domain, want string
	}{
		{usual, "blog.com", "https://blog.com"}, {usual, "a.localhost", "http://a.localhost"},
		{other, "blog.com", "https://blog.com:8443"}, {other, "a.localhost", "http://a.localhost:8080"},
	} {
		if got := tc.c.URL(tc.domain); got != tc.want {
			t.Errorf("%s = %s, want %s", tc.domain, got, tc.want)
		}
	}
}
