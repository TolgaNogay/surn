package server

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

var timeZero = time.Unix(0, 0)

var site = fstest.MapFS{
	"index.html":            {Data: []byte("home")},
	"login.html":            {Data: []byte("login page")},
	"login/__next.tree.txt": {Data: []byte("tree")},
	"404.html":              {Data: []byte("not found page")},
	"_next/static/a.js":     {Data: []byte("js")},
}

func get(panel fs.FS, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	New(nil, "", panel).ServeHTTP(w, httptest.NewRequest("GET", path, nil))
	return w
}

func TestStaticRoutes(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		path   string
		status int
		body   string
		cache  string
	}{
		{"/", 200, "home", "no-cache"},
		{"/login", 200, "login page", "no-cache"},
		{"/login?next=x", 200, "login page", "no-cache"},
		{"/login/__next.tree.txt", 200, "tree", "no-cache"},
		{"/_next/static/a.js", 200, "js", "public, max-age=31536000, immutable"},
		{"/_next/static/gone.js", 404, "not found page", "no-cache"},
		{"/nope", 404, "not found page", "no-cache"},
		{"/api/x", 404, `"error"`, "no-store"},
	} {
		w := get(site, c.path)
		if w.Code != c.status || !strings.Contains(w.Body.String(), c.body) {
			t.Errorf("%s = %d %q, want %d %q", c.path, w.Code, w.Body, c.status, c.body)
		}
		if got := w.Header().Get("Cache-Control"); got != c.cache {
			t.Errorf("%s Cache-Control = %q, want %q", c.path, got, c.cache)
		}
	}
}

func TestPanelNotBuilt(t *testing.T) {
	t.Parallel()
	w := get(fstest.MapFS{".gitkeep": {}}, "/")
	if w.Code != http.StatusServiceUnavailable || !strings.Contains(w.Body.String(), "make build") {
		t.Errorf("got %d %q", w.Code, w.Body)
	}
}

func TestSecurityHeaders(t *testing.T) {
	t.Parallel()
	for _, path := range []string{"/", "/api/x"} {
		h := get(site, path).Header()
		for name, want := range map[string]string{
			"X-Content-Type-Options":  "nosniff",
			"Referrer-Policy":         "no-referrer",
			"Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
		} {
			if h.Get(name) != want {
				t.Errorf("%s %s = %q", path, name, h.Get(name))
			}
		}
	}
}

func TestStaticRejectsPost(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	New(nil, "", site).ServeHTTP(w, httptest.NewRequest("POST", "/login", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Errorf("status = %d, want 405", w.Code)
	}
}
