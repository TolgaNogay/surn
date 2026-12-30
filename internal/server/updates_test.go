package server

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestNewerRelease(t *testing.T) {
	for _, tc := range []struct {
		latest, current string
		want            bool
	}{
		{"0.2.2", "0.2.1", true}, {"v0.10.0", "0.9.0", true},
		{"0.2.0", "0.2.1", false}, {"0.2.1", "0.2.1", false},
		{"0.2.1+build.2", "0.2.1+build.1", false},
		{"0.2.1-nightly.2", "0.2.1", false}, {"0.3.0-nightly.2", "0.2.1", true},
		{"0.3.0-nightly.10", "0.3.0-nightly.2", true},
		{"0.3.0", "0.3.0-rc.1", true}, {"invalid", "0.2.1", false},
	} {
		t.Run(tc.latest+"/"+tc.current, func(t *testing.T) {
			if got := newerRelease(tc.latest, tc.current); got != tc.want {
				t.Fatalf("got %v, want %v", got, tc.want)
			}
		})
	}
}

type releaseTransport func(*http.Request) (*http.Response, error)

// Keep update fixtures ahead of the panel version so these tests continue to
// exercise the update path after a release bump.
const testFutureRelease = "0.4.10"

func (f releaseTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestFetchReleaseVersion(t *testing.T) {
	for _, tc := range []struct {
		name, channel, path, body, want string
		status                          int
	}{
		{"stable", "stable", "/repos/TolgaNogay/surn-releases/releases/latest", `{"tag_name":"v0.3.0"}`, "0.3.0", 200},
		{"nightly", "nightly", "/repos/TolgaNogay/surn-releases/releases?per_page=100", `[{"tag_name":"v0.3.0-nightly.2","prerelease":true},{"tag_name":"v0.3.0-nightly.10","prerelease":true},{"tag_name":"v9.0.0","draft":true},{"tag_name":"nightly"}]`, "0.3.0-nightly.10", 200},
		{"limit", "stable", "/repos/TolgaNogay/surn-releases/releases/latest", `{}`, "", 403},
		{"invalid", "stable", "/repos/TolgaNogay/surn-releases/releases/latest", `{"tag_name":"nightly"}`, "", 200},
		{"malformed", "stable", "/repos/TolgaNogay/surn-releases/releases/latest", `{`, "", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			client := &http.Client{Transport: releaseTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.RequestURI() != tc.path || r.Header.Get("User-Agent") == "" {
					t.Fatalf("unexpected request: %v", r)
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.body)), Header: make(http.Header)}, nil
			})}
			got, err := fetchReleaseVersion(context.Background(), client, tc.channel)
			if got != tc.want || (err != nil) != (tc.want == "") {
				t.Fatalf("got %q, %v", got, err)
			}
		})
	}
}

func TestUpdateNoticeCachesAndKeepsLastResult(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	calls := 0
	// Keep the fixture ahead of the current panel version so this remains an
	// update-notice test after each release bump.
	s.versionChecker = func(context.Context, string) (string, error) { calls++; return testFutureRelease, nil }
	c.serve(s)
	first := c.do("GET", "/api/updates", "", nil)
	c.wantStatus(first, 200)
	if first.body["upToDate"] != false || first.body["latestVersion"] != testFutureRelease {
		t.Fatalf("unexpected notice: %s", first.raw)
	}
	c.wantStatus(c.do("GET", "/api/updates", "", nil), 200)
	if calls != 1 {
		t.Fatalf("checked %d times", calls)
	}

	cur, _ := c.st.UpdateSettings(context.Background())
	cur.LastCheckedAt = 0
	if _, err := c.st.SaveUpdateSettings(context.Background(), cur, time.Now()); err != nil {
		t.Fatal(err)
	}
	s.updateMu.Lock()
	s.updateAttempt = time.Time{}
	s.versionChecker = func(context.Context, string) (string, error) { calls++; return "", errors.New("offline") }
	s.updateMu.Unlock()
	failed := c.do("GET", "/api/updates", "", nil)
	c.wantStatus(failed, 200)
	if failed.body["latestVersion"] != testFutureRelease {
		t.Fatalf("lost cached release: %s", failed.raw)
	}
	c.wantStatus(c.do("GET", "/api/updates", "", nil), 200)
	if calls != 2 {
		t.Fatalf("failed checks not throttled: %d", calls)
	}
}
