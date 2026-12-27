package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"

	"surn/internal/auth"
	"surn/internal/store"
)

func gitAccount(ctx context.Context, client *http.Client, provider, origin, token string) string {
	path, header, value := "/api/v1/user", "Authorization", "token "+token
	if provider == "gitlab" {
		path, header, value = "/api/v4/user", "PRIVATE-TOKEN", token
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+path, nil)
	if err != nil {
		return ""
	}
	req.Header.Set(header, value)
	res, err := client.Do(req)
	if err != nil {
		return ""
	}
	defer res.Body.Close()
	var user struct{ Login, Username string }
	if res.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&user) != nil {
		return ""
	}
	if provider == "gitlab" {
		return user.Username
	}
	return user.Login
}

func (s *server) gitConnection(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	provider := r.PathValue("provider")
	if provider != "gitlab" && provider != "gitea" {
		http.NotFound(w, r)
		return
	}
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		c, err := s.store.GitConnection(ctx, provider)
		s.reply(w, r, http.StatusOK, map[string]any{"connection": c}, err)
		return
	case http.MethodDelete:
		err := s.store.DeleteGitConnection(ctx, provider)
		if err == nil {
			s.audit(r, "git.disconnect", provider, "")
		}
		s.done(w, r, err)
		return
	}
	var in struct {
		Origin string `json:"origin"`
		Token  string `json:"token"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	base, err := url.Parse(strings.TrimSpace(in.Origin))
	token := strings.TrimSpace(in.Token)
	if err != nil || base.Scheme != "https" || base.Hostname() == "" || base.User != nil || (base.Path != "" && base.Path != "/") || base.RawQuery != "" || base.Fragment != "" || token == "" || len(token) > 4096 {
		writeError(w, 422, "git_connection_failed")
		return
	}
	settings, err := s.store.AdvancedSettings(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	origin := "https://" + strings.ToLower(base.Host)
	client := migrationHTTPClient(settings.AllowedInternalTargets, settings.LocalhostTargets)
	defer client.CloseIdleConnections()
	account := gitAccount(ctx, client, provider, origin, token)
	if account == "" || strings.ContainsAny(account, ":\r\n") {
		writeError(w, 422, "git_connection_failed")
		return
	}
	sealed, err := auth.Seal(s.dataDir, "git:"+provider+":"+origin, []byte(token))
	if err != nil {
		internalError(w, r, err)
		return
	}
	c := store.GitConnection{Provider: provider, Origin: origin, Account: account, SealedToken: sealed}
	if err := s.store.AddGitConnection(ctx, c); err != nil {
		writeError(w, 409, "git_connection_failed")
		return
	}
	s.audit(r, "git.connect", provider, origin)
	writeJSON(w, http.StatusCreated, c)
}
