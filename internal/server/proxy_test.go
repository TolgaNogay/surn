package server

import (
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestParseTrustedProxies(t *testing.T) {
	t.Parallel()
	prefixes, err := ParseTrustedProxies("loopback, private, 198.51.100.7, 203.0.113.0/24")
	if err != nil {
		t.Fatalf("ParseTrustedProxies: %v", err)
	}
	if len(prefixes) != 8 {
		t.Fatalf("len = %d, want 8: %v", len(prefixes), prefixes)
	}
	if _, err := ParseTrustedProxies("not-an-ip"); err == nil {
		t.Error("expected error on invalid IP")
	}
	if _, err := ParseTrustedProxies("10.0.0.0/99"); err == nil {
		t.Error("expected error on invalid CIDR")
	}
}

func TestTrustedProxyClientIPAndRateLimiting(t *testing.T) {
	t.Parallel()

	t.Run("untrusted peer cannot spoof X-Forwarded-For or X-Forwarded-Proto", func(t *testing.T) {
		proxies, _ := ParseTrustedProxies("10.0.0.1")
		c := newClient(t)
		c.serve(func() *server {
			s := newServer(c.st, c.deploys, c.dir, 10)
			s.trustedProxies = proxies
			return s
		}())
		c.register()

		// Peer is 127.0.0.1 (not in 10.0.0.1), so X-Forwarded-* must be ignored.
		for range 10 {
			r := c.do("POST", "/api/login", `{"login":"ada","password":"wrong"}`, map[string]string{
				"X-Forwarded-For":   "198.51.100.5",
				"X-Forwarded-Proto": "https",
			})
			if r.status != 401 {
				t.Fatalf("expected 401, got %d", r.status)
			}
			for _, ck := range r.cookies {
				if ck.Secure {
					t.Fatal("untrusted proxy set Secure cookie")
				}
			}
		}
		// 11th attempt from another spoofed X-Forwarded-For must still be blocked under 127.0.0.1.
		r := c.do("POST", "/api/login", `{"login":"ada","password":"wrong"}`, map[string]string{
			"X-Forwarded-For": "203.0.113.99",
		})
		if r.status != 429 {
			t.Fatalf("expected 429 rate limit ignoring spoofed header, got %d %s", r.status, r.raw)
		}
	})

	t.Run("trusted proxy resolves real client IP and HTTPS headers", func(t *testing.T) {
		proxies, _ := ParseTrustedProxies("loopback, 10.0.0.0/8")
		c := newClient(t)
		c.register()

		h := NewWithOptions(c.st, c.deploys, c.dir, fstest.MapFS{"index.html": {Data: []byte("ok")}}, nil, Options{
			TrustedProxies: proxies,
			TrustedOrigin:  "https://panel.example.com",
		})
		srv := httptest.NewServer(h)
		t.Cleanup(srv.Close)
		c.url = srv.URL

		// Spoofed leftmost IP + real client IP + intermediate trusted proxy:
		// right-to-left skipping trusted 10.0.0.5 selects 198.51.100.20, NOT spoofed 1.1.1.1.
		for range 10 {
			r := c.do("POST", "/api/login", `{"login":"ada","password":"wrong"}`, map[string]string{
				"X-Forwarded-For":   "1.1.1.1, 198.51.100.20, 10.0.0.5",
				"X-Forwarded-Proto": "https",
				"Origin":            "https://panel.example.com",
			})
			if r.status != 401 {
				t.Fatalf("got %d %s, want 401", r.status, r.raw)
			}
			if hsts := r.header.Get("Strict-Transport-Security"); !strings.Contains(hsts, "max-age=") {
				t.Fatalf("missing HSTS header behind trusted HTTPS proxy: %q", hsts)
			}
		}

		// Same client IP 198.51.100.20 is now rate-limited even without spoofed prefix.
		r := c.do("POST", "/api/login", `{"login":"ada","password":"wrong"}`, map[string]string{
			"X-Forwarded-For":   "198.51.100.20",
			"X-Forwarded-Proto": "https",
		})
		if r.status != 429 {
			t.Fatalf("expected 429 for 198.51.100.20, got %d", r.status)
		}

		// Different real user 198.51.100.21 can still log in and gets a Secure cookie.
		r = c.do("POST", "/api/login", `{"login":"ada","password":"`+password+`"}`, map[string]string{
			"X-Forwarded-For":   "198.51.100.21",
			"X-Forwarded-Proto": "https",
			"Origin":            "https://panel.example.com",
		})
		if r.status != 200 {
			t.Fatalf("valid login from other proxied IP = %d %s", r.status, r.raw)
		}
		var hasSecure bool
		for _, ck := range r.cookies {
			if ck.Name == sessionCookie && ck.Secure {
				hasSecure = true
			}
		}
		if !hasSecure {
			t.Fatal("expected Secure session cookie behind trusted HTTPS proxy")
		}
	})
}
