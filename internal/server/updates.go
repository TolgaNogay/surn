package server

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"surn/internal/backup"
	"surn/internal/store"
	"surn/internal/version"
)

// The panel polls this small endpoint; only a due check contacts GitHub.
func (s *server) updateNotice(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	s.updateMu.Lock()
	defer s.updateMu.Unlock()
	cur, err := s.store.UpdateSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	now := time.Now()
	due, _ := backup.CronMatches(cur.CheckFrequency, now)
	if (cur.LastCheckedAt == 0 || (due && cur.LastCheckedAt < now.Truncate(time.Minute).Unix())) && now.Sub(s.updateAttempt) >= time.Minute {
		// Keep the previous result on network failure, and throttle retries across tabs.
		if next, checkErr := s.refreshRelease(r.Context(), cur); checkErr == nil {
			cur = next
		}
	}
	s.reply(w, r, http.StatusOK, makeUpdateView(cur), nil)
}

func (s *server) refreshRelease(ctx context.Context, cur store.UpdateSettings) (store.UpdateSettings, error) {
	s.updateAttempt = time.Now()
	latest, err := s.versionChecker(ctx, cur.Channel)
	if err != nil {
		return cur, err
	}
	cur.LatestVersion = strings.TrimPrefix(strings.TrimSpace(latest), "v")
	cur.LastCheckedAt = time.Now().Unix()
	return s.store.SaveUpdateSettings(ctx, cur, time.Now())
}

func githubReleaseVersion(ctx context.Context, channel string) (string, error) {
	return fetchReleaseVersion(ctx, &http.Client{Timeout: 8 * time.Second}, channel)
}

func fetchReleaseVersion(ctx context.Context, client *http.Client, channel string) (string, error) {
	endpoint := "https://api.github.com/repos/TolgaNogay/surn-releases/releases"
	if channel == "nightly" {
		endpoint += "?per_page=100"
	} else {
		endpoint += "/latest"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn/"+currentPanelVersion)
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("release check: HTTP %d", resp.StatusCode)
	}
	type release struct {
		Tag        string `json:"tag_name"`
		Draft      bool   `json:"draft"`
		Prerelease bool   `json:"prerelease"`
	}
	dec := json.NewDecoder(io.LimitReader(resp.Body, 2<<20))
	var releases []release
	if channel == "nightly" {
		err = dec.Decode(&releases)
	} else {
		var latest release
		err = dec.Decode(&latest)
		releases = append(releases, latest)
	}
	if err != nil {
		return "", err
	}
	best := ""
	for _, rel := range releases {
		tag := strings.TrimPrefix(rel.Tag, "v")
		if rel.Draft || (channel != "nightly" && rel.Prerelease) || !releasePattern.MatchString(tag) {
			continue
		}
		if best == "" || newerRelease(tag, best) {
			best = tag
		}
	}
	if best == "" {
		return "", fmt.Errorf("release check: no versioned release")
	}
	return best, nil
}

var releasePattern = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-([0-9A-Za-z-]+\.)*[0-9A-Za-z-]+)?(\+([0-9A-Za-z-]+\.)*[0-9A-Za-z-]+)?$`)

func newerRelease(latest, current string) bool { return version.Newer(latest, current) }
