package server

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"surn/internal/store"
)

func TestAdministrativeSecurityBoundariesWithoutSession(t *testing.T) {
	c := newClient(t)
	for _, tc := range []struct{ method, path, body string }{
		{"GET", "/api/settings/backup/s3/secret", ""},
		{"GET", "/api/settings/email/secret", ""},
		{"GET", "/api/apps/1/variables/SECRET", ""},
		{"GET", "/api/apps/1/files?path=/etc/passwd", ""},
		{"GET", "/api/update-job", ""},
		{"POST", "/api/update-job", `{"releaseId":"x"}`},
		{"DELETE", "/api/apps/1", `{"password":"x"}`},
		{"GET", "/api/settings/authentication/github/secret", ""},
	} {
		c.wantStatus(c.do(tc.method, tc.path, tc.body, nil), http.StatusUnauthorized)
	}
}

func TestOIDCRejectsUnsafeDiscoveredEndpointSchemes(t *testing.T) {
	c := newClient(t)
	s := newServer(c.st, c.deploys, c.dir, 0)
	for _, field := range []string{"authorization_endpoint", "token_endpoint", "userinfo_endpoint"} {
		for _, bad := range []string{"javascript:alert(1)", "data:text/html,test", "file:///etc/passwd", "//example.com/auth", "https://user:pass@example.com/auth"} {
			doc := map[string]string{"authorization_endpoint": "https://idp.example/auth", "token_endpoint": "https://idp.example/token", "userinfo_endpoint": "https://idp.example/user"}
			doc[field] = bad
			raw, _ := json.Marshal(doc)
			s.oauthClient = &http.Client{Transport: roundTripFunc(func(*http.Request) (*http.Response, error) {
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(raw))), Header: make(http.Header)}, nil
			})}
			if _, err := s.resolveOAuthEndpoints(t.Context(), "oidc", store.OAuthProvider{ExtraURL: "https://idp.example"}); err == nil {
				t.Errorf("accepted %s=%q", field, bad)
			}
		}
	}
}

func TestRemoteServerRejectsSSHOptionNames(t *testing.T) {
	c, _ := newSite(t)
	c.wantField(c.post("/api/servers/nodes", values{"name": "test", "address": "192.0.2.1", "sshUser": "-oProxyCommand=id", "sshPort": 22, "timeoutSec": 10}), "sshUser")
}
