package server

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestReleaseKeys(t *testing.T) {
	key := releaseKey("0.3.0-demo")
	if key != "7069e49436e6d70c302e332e302d64656d6f" {
		t.Fatalf("demo key changed: %s", key)
	}
	if version, ok := releaseVersion(key); !ok || version != "0.3.0-demo" {
		t.Fatalf("round trip: %q %v", version, ok)
	}
	for _, bad := range []string{"", "nope", "0000000000000000302e332e30", key + "0", releaseKey("../../etc/passwd")} {
		if _, ok := releaseVersion(bad); ok {
			t.Fatalf("accepted %q", bad)
		}
	}
}

func TestFetchReleaseDetails(t *testing.T) {
	for _, tc := range []struct {
		name, body string
		status     int
		wantErr    bool
	}{
		{"notes", `{"tag_name":"v0.3.0","name":"Surn update","body":"## Changes\n- Fixed menus","published_at":"2026-12-21T10:00:00Z"}`, 200, false},
		{"empty notes", `{"tag_name":"v0.3.0","body":""}`, 200, false},
		{"draft", `{"tag_name":"v0.3.0","draft":true}`, 200, true},
		{"wrong version", `{"tag_name":"v0.4.0"}`, 200, true},
		{"missing", `{}`, 404, true},
		{"offline", `{}`, 503, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := &http.Client{Transport: releaseTransport(func(r *http.Request) (*http.Response, error) {
				if !strings.HasPrefix(r.URL.Path, "/repos/TolgaNogay/surn-releases/releases/tags/") {
					t.Fatalf("unexpected URL: %s", r.URL)
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body)), Header: make(http.Header)}, nil
			})}
			got, err := fetchReleaseDetails(context.Background(), client, "0.3.0")
			if (err != nil) != tc.wantErr {
				t.Fatalf("got %+v, %v", got, err)
			}
			if err == nil && (got.ID != releaseKey("0.3.0") || got.Version != "0.3.0" || got.URL != "https://github.com/TolgaNogay/surn-releases/releases/tag/v0.3.0") {
				t.Fatalf("unexpected notes: %+v", got)
			}
		})
	}
}
