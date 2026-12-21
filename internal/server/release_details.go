package server

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"surn/internal/problem"
)

var releaseKeyPattern = regexp.MustCompile(`^[a-f0-9]{18,256}$`)

// Version-derived opaque keys keep old release links usable after an upgrade,
// without persisting a separate index of releases in every Surn installation.
func releaseKey(version string) string {
	sum := sha256.Sum256([]byte(version))
	return fmt.Sprintf("%x", sum[:8]) + hex.EncodeToString([]byte(version))
}

func releaseVersion(key string) (string, bool) {
	if !releaseKeyPattern.MatchString(key) {
		return "", false
	}
	raw, err := hex.DecodeString(key[16:])
	version := string(raw)
	return version, err == nil && releasePattern.MatchString(version) && releaseKey(version) == key
}

type releaseDetailsView struct {
	ID          string `json:"id"`
	Version     string `json:"version"`
	Title       string `json:"title"`
	Body        string `json:"body"`
	PublishedAt string `json:"publishedAt"`
	URL         string `json:"url"`
	Prerelease  bool   `json:"prerelease"`
	CanUpdate   bool   `json:"canUpdate"`
}

func (s *server) releaseDetails(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	version, ok := releaseVersion(r.PathValue("release"))
	if !ok {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	out, err := fetchReleaseDetails(r.Context(), &http.Client{Timeout: 8 * time.Second}, version)
	if err == errReleaseNotFound {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	out.CanUpdate = newerRelease(out.Version, currentPanelVersion)
	s.reply(w, r, http.StatusOK, out, err)
}

var errReleaseNotFound = fmt.Errorf("release not found")

func fetchReleaseDetails(ctx context.Context, client *http.Client, version string) (releaseDetailsView, error) {
	// Public tags conventionally start with v; also support unprefixed tags.
	for _, tag := range []string{"v" + version, version} {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.github.com/repos/TolgaNogay/surn-releases/releases/tags/"+url.PathEscape(tag), nil)
		if err != nil {
			return releaseDetailsView{}, err
		}
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", "Surn/"+currentPanelVersion)
		resp, err := client.Do(req)
		if err != nil {
			return releaseDetailsView{}, err
		}
		if resp.StatusCode == http.StatusNotFound {
			resp.Body.Close()
			continue
		}
		if resp.StatusCode != http.StatusOK {
			resp.Body.Close()
			return releaseDetailsView{}, fmt.Errorf("release notes: HTTP %d", resp.StatusCode)
		}
		var rel struct {
			Tag         string `json:"tag_name"`
			Name        string `json:"name"`
			Body        string `json:"body"`
			PublishedAt string `json:"published_at"`
			Draft       bool   `json:"draft"`
			Prerelease  bool   `json:"prerelease"`
		}
		err = json.NewDecoder(io.LimitReader(resp.Body, 2<<20)).Decode(&rel)
		resp.Body.Close()
		if err != nil {
			return releaseDetailsView{}, err
		}
		if rel.Draft || strings.TrimPrefix(rel.Tag, "v") != version {
			return releaseDetailsView{}, errReleaseNotFound
		}
		title := strings.TrimSpace(rel.Name)
		if title == "" {
			title = "Surn " + version
		}
		return releaseDetailsView{ID: releaseKey(version), Version: version, Title: title, Body: rel.Body, PublishedAt: rel.PublishedAt, URL: "https://github.com/TolgaNogay/surn-releases/releases/tag/" + url.PathEscape(rel.Tag), Prerelease: rel.Prerelease}, nil
	}
	return releaseDetailsView{}, errReleaseNotFound
}
