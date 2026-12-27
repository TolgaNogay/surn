package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"surn/internal/auth"
	"surn/internal/store"
)

func TestGitConnectionProviders(t *testing.T) {
	for _, tc := range []struct{ provider, path, header, value, body string }{
		{"gitlab", "/api/v4/user", "PRIVATE-TOKEN", "sample", `{"username":"ada"}`},
		{"gitea", "/api/v1/user", "Authorization", "token sample", `{"login":"ada"}`},
	} {
		t.Run(tc.provider, func(t *testing.T) {
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.URL.Path != tc.path || r.Header.Get(tc.header) != tc.value {
					w.WriteHeader(401)
					return
				}
				_, _ = w.Write([]byte(tc.body))
			}))
			defer srv.Close()
			if gitAccount(t.Context(), srv.Client(), tc.provider, srv.URL, "sample") != "ada" {
				t.Fatal("account lookup failed")
			}
			if gitAccount(t.Context(), srv.Client(), tc.provider, srv.URL, "wrong") != "" {
				t.Fatal("invalid token accepted")
			}
		})
	}
}

func TestGitConnectionAPI(t *testing.T) {
	c := newClient(t)
	path := "/api/integrations/git/gitlab"
	c.wantStatus(c.send("GET", path, nil), 401)
	c.register()
	c.wantStatus(c.post(path, values{"origin": "http://git.example.org", "token": "sample"}), 422)
	c.wantStatus(c.post(path, values{"origin": "https://user@git.example.org", "token": "sample"}), 422)
	sealed, err := auth.Seal(c.dir, "git:gitlab:https://git.example.org", []byte("sample"))
	if err != nil {
		t.Fatal(err)
	}
	if err = c.st.AddGitConnection(t.Context(), store.GitConnection{Provider: "gitlab", Origin: "https://git.example.org", Account: "ada", SealedToken: sealed}); err != nil {
		t.Fatal(err)
	}
	got := c.send("GET", path, nil)
	c.wantStatus(got, 200)
	if !strings.Contains(got.raw, `"account":"ada"`) || strings.Contains(strings.ToLower(got.raw), "token") {
		t.Fatal("unexpected account response")
	}
	if c.send("GET", "/api/integrations/git/gitea", nil).body["connection"] != nil {
		t.Fatal("provider mismatch")
	}
	c.wantStatus(c.send("DELETE", path, nil), 204)
	if c.send("GET", path, nil).body["connection"] != nil {
		t.Fatal("not removed")
	}
}
