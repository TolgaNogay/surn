package server

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestAddonLoginNavigation(t *testing.T) {
	c := newClient(t)
	c.http.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for _, path := range []string{"/api/addons/dozzle/ui/", "/api/addons/netdata/ui", "/api/addons/dozzle/ui/logs?x=1&y=2"} {
		nav := c.do("GET", path, "", map[string]string{"Accept": "text/html,application/xhtml+xml", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"})
		c.wantStatus(nav, 302)
		c.wantStatus(c.do("GET", path, "", map[string]string{"Accept": "text/html,application/xhtml+xml"}), 302)
		if nav.header.Get("Location") != "/login?redirect="+url.QueryEscape(path) || nav.header.Get("Cache-Control") != "no-store" {
			t.Fatal(nav.header)
		}
		for _, headers := range []map[string]string{nil, {"Accept": "application/json"}, {"Accept": "text/html", "Sec-Fetch-Mode": "cors"}, {"Accept": "text/html", "X-Requested-With": "XMLHttpRequest"}} {
			res := c.do("GET", path, "", headers)
			if res.status != 401 || res.body["error"] != "session_needed" {
				t.Fatalf("%d: %s", res.status, res.raw)
			}
		}
	}
	c.wantStatus(c.do("GET", "/api/addons", "", map[string]string{"Accept": "text/html"}), 401)
}

func TestMCPLoginNavigation(t *testing.T) {
	for _, headers := range []map[string]string{
		{"Accept": "text/html,application/xhtml+xml", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Dest": "document"},
		{"Accept": "text/html,application/xhtml+xml"},
	} {
		r := httptest.NewRequest("GET", "http://panel.test/mcp", nil)
		for key, value := range headers {
			r.Header.Set(key, value)
		}
		w := httptest.NewRecorder()
		if !redirectMCPLogin(w, r) || w.Code != http.StatusFound {
			t.Fatalf("expected browser navigation redirect: %d", w.Code)
		}
		if got := w.Header().Get("Location"); got != "/login?redirect=%2Fmcp" {
			t.Fatalf("unexpected redirect %q", got)
		}
	}

	for _, headers := range []map[string]string{nil, {"Accept": "application/json"}, {"Accept": "text/html", "Sec-Fetch-Mode": "cors"}} {
		r := httptest.NewRequest("GET", "http://panel.test/mcp", nil)
		for key, value := range headers {
			r.Header.Set(key, value)
		}
		w := httptest.NewRecorder()
		if redirectMCPLogin(w, r) {
			t.Fatal("non-browser MCP request was redirected")
		}
	}
}

func TestAddonReturnPath(t *testing.T) {
	for _, raw := range []string{"https://example.org", "//example.org", "/api/me", "/api/addons/dozzle/ui-other", "/api/addons/dozzle/ui/../other", "/api/addons/netdata/ui/%2e%2e/x", "/api/addons/netdata/ui/%5c"} {
		if addonReturnPath(raw) != "" {
			t.Errorf("unexpected target %q", raw)
		}
	}
}

func TestAddonSessionCookie(t *testing.T) {
	for _, secure := range []bool{true, false} {
		w := httptest.NewRecorder()
		setCookie(w, secure, "test", 60)
		cookies := w.Result().Cookies()
		if len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode || cookies[0].Secure != secure {
			t.Fatal("unexpected session cookie flags")
		}
	}
}

func TestAddonProxyKeepsPanelCredentialsLocal(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "theme=dark" {
			t.Error("unexpected credentials forwarded")
		}
		w.Header().Add("Set-Cookie", "surn_session=test; Path=/")
		w.Header().Add("Set-Cookie", "theme=light; Path=/api/addons/dozzle/ui")
	}))
	defer upstream.Close()
	target, _ := url.Parse(upstream.URL)
	req := httptest.NewRequest("GET", "/api/addons/dozzle/ui/", nil)
	req.Header.Set("Authorization", "Bearer test")
	req.Header.Set("Cookie", "surn_session=test; theme=dark; surn_oauth=state")
	w := httptest.NewRecorder()
	addonProxy(target, "dozzle").ServeHTTP(w, req)
	if got := w.Result().Cookies(); len(got) != 1 || got[0].Name != "theme" {
		t.Fatal("unexpected upstream cookie")
	}
}
