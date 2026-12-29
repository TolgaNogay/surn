package server

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

const ghOAuthStateCookie = "surn_gh_oauth_state"

type githubIntegrationInput struct {
	Name           string `json:"name"`
	Account        string `json:"account"`
	APIURL         string `json:"apiUrl"`
	AppID          string `json:"appId"`
	InstallationID string `json:"installationId"`
	ClientID       string `json:"clientId"`
	Token          string `json:"token"`
	WebhookSecret  string `json:"webhookSecret"`
}

func normalizeGitHubInput(in githubIntegrationInput, requireToken bool) (githubIntegrationInput, map[string]problem.Code) {
	in.Name = strings.TrimSpace(in.Name)
	in.Account = strings.TrimSpace(in.Account)
	in.APIURL = strings.TrimRight(strings.TrimSpace(in.APIURL), "/")
	if in.APIURL == "" {
		in.APIURL = "https://api.github.com"
	}
	in.AppID = strings.TrimSpace(in.AppID)
	in.InstallationID = strings.TrimSpace(in.InstallationID)
	in.ClientID = strings.TrimSpace(in.ClientID)
	in.Token = strings.TrimSpace(in.Token)
	in.WebhookSecret = strings.TrimSpace(in.WebhookSecret)

	fields := make(map[string]problem.Code)
	if _, wrong := project.CleanName(in.Name); wrong != "" {
		fields["name"] = wrong
	}
	u, err := url.Parse(in.APIURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		fields["apiUrl"] = problem.PanelURLInvalid
	}
	if requireToken && in.Token == "" {
		fields["token"] = problem.ClientSecretMissing
	}
	return in, fields
}

type githubIntegrationsResponse struct {
	Items           []store.GitHubIntegration `json:"items"`
	OAuthConfigured bool                      `json:"oauthConfigured"`
}

func (s *server) githubIntegrationsHandler(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.GitHubIntegrations(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	oauthConfigured := false
	if row, err := s.store.OAuthProvider(r.Context(), "github"); err == nil {
		oauthConfigured = row.Enabled && row.ClientID != "" && len(row.SealedSecret) > 0
	}
	writeJSON(w, http.StatusOK, githubIntegrationsResponse{
		Items:           list,
		OAuthConfigured: oauthConfigured,
	})
}

func (s *server) panelBaseURL(r *http.Request) string {
	if gen, err := s.store.GeneralSettings(r.Context()); err == nil && gen.PanelURL != "" {
		return strings.TrimRight(gen.PanelURL, "/")
	}
	if s.trustedOrigin != "" {
		return strings.TrimRight(s.trustedOrigin, "/")
	}
	scheme := "http"
	if s.isHTTPS(r) {
		scheme = "https"
	}
	return fmt.Sprintf("%s://%s", scheme, r.Host)
}

func (s *server) githubOAuthStartHandler(w http.ResponseWriter, r *http.Request) {
	row, err := s.store.OAuthProvider(r.Context(), "github")
	if err != nil || !row.Enabled || row.ClientID == "" || len(row.SealedSecret) == 0 {
		http.Redirect(w, r, "/integrations/github?error=oauth_not_configured", http.StatusFound)
		return
	}
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		internalError(w, r, err)
		return
	}
	state := base64.RawURLEncoding.EncodeToString(raw)
	sealed, err := auth.Seal(s.dataDir, "github:oauth_state", []byte(state))
	if err != nil {
		internalError(w, r, err)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     ghOAuthStateCookie,
		Value:    base64.RawURLEncoding.EncodeToString(sealed),
		Path:     "/",
		MaxAge:   600,
		HttpOnly: true,
		Secure:   s.isHTTPS(r),
		SameSite: http.SameSiteLaxMode,
	})

	callbackURL := s.panelBaseURL(r) + "/api/integrations/github/oauth/callback"
	q := url.Values{
		"client_id":    {row.ClientID},
		"redirect_uri": {callbackURL},
		"scope":        {"repo read:user admin:repo_hook"},
		"state":        {state},
	}
	http.Redirect(w, r, "https://github.com/login/oauth/authorize?"+q.Encode(), http.StatusFound)
}

func (s *server) githubOAuthCallbackHandler(w http.ResponseWriter, r *http.Request) {
	fail := func(code string) {
		http.Redirect(w, r, "/integrations/github?error="+url.QueryEscape(code), http.StatusFound)
	}
	cookie, err := r.Cookie(ghOAuthStateCookie)
	if err != nil {
		fail("oauth_state")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: ghOAuthStateCookie, Value: "", Path: "/", MaxAge: -1, HttpOnly: true})
	sealed, err := base64.RawURLEncoding.DecodeString(cookie.Value)
	if err != nil {
		fail("oauth_state")
		return
	}
	expectedState, err := auth.Unseal(s.dataDir, "github:oauth_state", sealed)
	if err != nil {
		fail("oauth_state")
		return
	}
	gotState := r.URL.Query().Get("state")
	if subtle.ConstantTimeCompare([]byte(gotState), expectedState) != 1 {
		fail("oauth_state")
		return
	}
	code := r.URL.Query().Get("code")
	if code == "" {
		fail("oauth_denied")
		return
	}
	row, err := s.store.OAuthProvider(r.Context(), "github")
	if err != nil || !row.Enabled || row.ClientID == "" || len(row.SealedSecret) == 0 {
		fail("oauth_not_configured")
		return
	}
	secretBytes, err := auth.Unseal(s.dataDir, "oauth:github", row.SealedSecret)
	if err != nil {
		fail("oauth_failed")
		return
	}

	callbackURL := s.panelBaseURL(r) + "/api/integrations/github/oauth/callback"
	accessToken, err := s.exchangeOAuthCode(r.Context(), "https://github.com/login/oauth/access_token", row.ClientID, string(secretBytes), code, callbackURL, "")
	if err != nil || accessToken == "" {
		fail("oauth_exchange")
		return
	}

	client := s.backupHooks.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://api.github.com/user", nil)
	if err != nil {
		fail("oauth_user")
		return
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn-Panel")
	resp, err := client.Do(req)
	if err != nil || resp.StatusCode >= 300 {
		if resp != nil {
			_ = resp.Body.Close()
		}
		fail("oauth_user")
		return
	}
	var ghUser struct {
		Login string `json:"login"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&ghUser)
	_ = resp.Body.Close()

	sealedToken, err := auth.Seal(s.dataDir, "github:token", []byte(accessToken))
	if err != nil {
		fail("oauth_seal")
		return
	}
	label := "GitHub"
	if ghUser.Login != "" {
		label = "GitHub (" + ghUser.Login + ")"
	}
	created, err := s.store.CreateGitHubIntegration(r.Context(), store.GitHubIntegration{
		Name:        label,
		Account:     ghUser.Login,
		APIURL:      "https://api.github.com",
		ClientID:    row.ClientID,
		SealedToken: sealedToken,
	})
	if err != nil {
		fail("oauth_save")
		return
	}
	_ = s.store.SetGitHubIntegrationStatus(r.Context(), created.ID, ghUser.Login, "ok", time.Now().Unix())
	s.audit(r, "integration.github.oauth", strconv.FormatInt(created.ID, 10), ghUser.Login)
	http.Redirect(w, r, "/integrations/github?connected=oauth", http.StatusFound)
}

func (s *server) githubManifestPrepareHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name         string `json:"name"`
		Organization string `json:"organization"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	appName := strings.TrimSpace(in.Name)
	if appName == "" {
		appName = "surn-deploy"
	}
	base := s.panelBaseURL(r)
	hookURL := base + "/api/webhooks/github"
	hookActive := true
	if u, err := url.Parse(base); err == nil {
		host := strings.ToLower(u.Hostname())
		if host == "" || host == "localhost" || host == "127.0.0.1" || host == "::1" || strings.HasSuffix(host, ".local") {
			hookURL = "https://example.com/api/webhooks/github"
			hookActive = false
		}
	}
	manifestObj := map[string]any{
		"name":   appName,
		"url":    base,
		"public": false,
		"hook_attributes": map[string]any{
			"url":    hookURL,
			"active": hookActive,
		},
		"redirect_url": base + "/api/integrations/github/manifest/callback",
		"setup_url":    base + "/integrations/github?connected=app",
		"default_permissions": map[string]string{
			"contents":       "read",
			"metadata":       "read",
			"pull_requests":  "write",
			"administration": "write",
		},
		"default_events": []string{"push", "pull_request"},
	}
	manifestBytes, err := json.Marshal(manifestObj)
	if err != nil {
		internalError(w, r, err)
		return
	}
	org := strings.TrimSpace(in.Organization)
	actionURL := "https://github.com/settings/apps/new"
	if org != "" {
		actionURL = "https://github.com/organizations/" + url.PathEscape(org) + "/settings/apps/new"
	}
	writeJSON(w, http.StatusOK, map[string]string{
		"actionUrl": actionURL,
		"manifest":  string(manifestBytes),
	})
}

func (s *server) githubManifestCallbackHandler(w http.ResponseWriter, r *http.Request) {
	code := r.URL.Query().Get("code")
	if code == "" {
		http.Redirect(w, r, "/integrations/github?error=manifest_code", http.StatusFound)
		return
	}
	client := s.backupHooks.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, "https://api.github.com/app-manifests/"+url.PathEscape(code)+"/conversions", nil)
	if err != nil {
		http.Redirect(w, r, "/integrations/github?error=manifest_failed", http.StatusFound)
		return
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn-Panel")
	resp, err := client.Do(req)
	if err != nil || resp.StatusCode >= 300 {
		if resp != nil {
			_ = resp.Body.Close()
		}
		http.Redirect(w, r, "/integrations/github?error=manifest_exchange", http.StatusFound)
		return
	}
	var conv struct {
		ID            int64  `json:"id"`
		Slug          string `json:"slug"`
		Name          string `json:"name"`
		ClientID      string `json:"client_id"`
		WebhookSecret string `json:"webhook_secret"`
		PEM           string `json:"pem"`
		Owner         struct {
			Login string `json:"login"`
		} `json:"owner"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&conv)
	_ = resp.Body.Close()

	sealedPEM, err := auth.Seal(s.dataDir, "github:token", []byte(conv.PEM))
	if err != nil {
		http.Redirect(w, r, "/integrations/github?error=manifest_seal", http.StatusFound)
		return
	}
	var sealedWebhook []byte
	if conv.WebhookSecret != "" {
		sealedWebhook, _ = auth.Seal(s.dataDir, "github:webhook", []byte(conv.WebhookSecret))
	}
	name := conv.Name
	if name == "" {
		name = "GitHub App"
	}
	created, err := s.store.CreateGitHubIntegration(r.Context(), store.GitHubIntegration{
		Name:          name,
		Account:       conv.Owner.Login,
		APIURL:        "https://api.github.com",
		AppID:         strconv.FormatInt(conv.ID, 10),
		ClientID:      conv.ClientID,
		SealedToken:   sealedPEM,
		WebhookSecret: sealedWebhook,
	})
	if err != nil {
		http.Redirect(w, r, "/integrations/github?error=manifest_save", http.StatusFound)
		return
	}
	s.audit(r, "integration.github.manifest", strconv.FormatInt(created.ID, 10), name)
	if conv.Slug != "" {
		http.Redirect(w, r, "https://github.com/apps/"+url.PathEscape(conv.Slug)+"/installations/new", http.StatusFound)
		return
	}
	http.Redirect(w, r, "/integrations/github?connected=app", http.StatusFound)
}

func (s *server) createGitHubIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	var raw githubIntegrationInput
	if !s.readJSON(w, r, &raw) {
		return
	}
	in, fields := normalizeGitHubInput(raw, true)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedToken, err := auth.Seal(s.dataDir, "github:token", []byte(in.Token))
	if err != nil {
		internalError(w, r, err)
		return
	}
	var sealedWebhook []byte
	if in.WebhookSecret != "" {
		sealedWebhook, err = auth.Seal(s.dataDir, "github:webhook", []byte(in.WebhookSecret))
		if err != nil {
			internalError(w, r, err)
			return
		}
	}

	created, err := s.store.CreateGitHubIntegration(r.Context(), store.GitHubIntegration{
		Name:           in.Name,
		Account:        in.Account,
		APIURL:         in.APIURL,
		AppID:          in.AppID,
		InstallationID: in.InstallationID,
		ClientID:       in.ClientID,
		SealedToken:    sealedToken,
		WebhookSecret:  sealedWebhook,
	})
	if err == nil {
		s.audit(r, "integration.github.create", strconv.FormatInt(created.ID, 10), created.Name)
	}
	s.reply(w, r, http.StatusCreated, created, err)
}

func (s *server) updateGitHubIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.GitHubIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	var raw githubIntegrationInput
	if !s.readJSON(w, r, &raw) {
		return
	}
	in, fields := normalizeGitHubInput(raw, len(cur.SealedToken) == 0)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedToken := cur.SealedToken
	if in.Token != "" {
		sealedToken, err = auth.Seal(s.dataDir, "github:token", []byte(in.Token))
		if err != nil {
			internalError(w, r, err)
			return
		}
	}
	sealedWebhook := cur.WebhookSecret
	if in.WebhookSecret != "" {
		sealedWebhook, err = auth.Seal(s.dataDir, "github:webhook", []byte(in.WebhookSecret))
		if err != nil {
			internalError(w, r, err)
			return
		}
	}

	cur.Name = in.Name
	cur.Account = in.Account
	cur.APIURL = in.APIURL
	cur.AppID = in.AppID
	cur.InstallationID = in.InstallationID
	cur.ClientID = in.ClientID
	cur.SealedToken = sealedToken
	cur.WebhookSecret = sealedWebhook

	if err := s.store.UpdateGitHubIntegration(r.Context(), cur); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "integration.github.update", strconv.FormatInt(id, 10), cur.Name)
	updated, err := s.store.GitHubIntegration(r.Context(), id)
	s.reply(w, r, http.StatusOK, updated, err)
}

func (s *server) deleteGitHubIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteGitHubIntegration(r.Context(), id)
	if err == nil {
		s.audit(r, "integration.github.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func isGitHubAppKey(cur store.GitHubIntegration, token []byte) bool {
	return cur.AppID != "" && strings.Contains(string(token), "-----BEGIN")
}

func signGitHubAppJWT(appID string, pemBytes []byte) (string, error) {
	block, _ := pem.Decode(pemBytes)
	if block == nil {
		return "", fmt.Errorf("invalid PEM private key")
	}
	var rsaKey *rsa.PrivateKey
	if k, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		rsaKey = k
	} else if k8, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		var ok bool
		rsaKey, ok = k8.(*rsa.PrivateKey)
		if !ok {
			return "", fmt.Errorf("PEM key is not RSA")
		}
	} else {
		return "", fmt.Errorf("parse private key: %w", err)
	}

	now := time.Now().Unix()
	headerJSON, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	payloadJSON, _ := json.Marshal(map[string]any{"iat": now - 60, "exp": now + 540, "iss": appID})
	signingInput := base64.RawURLEncoding.EncodeToString(headerJSON) + "." + base64.RawURLEncoding.EncodeToString(payloadJSON)
	sum := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, rsaKey, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func (s *server) githubAppInstallationToken(ctx context.Context, client *http.Client, cur store.GitHubIntegration, pemBytes []byte) (token string, installationID string, account string, err error) {
	jwt, err := signGitHubAppJWT(cur.AppID, pemBytes)
	if err != nil {
		return "", "", "", err
	}
	installationID = cur.InstallationID
	if installationID == "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, cur.APIURL+"/app/installations", nil)
		if err != nil {
			return "", "", "", err
		}
		req.Header.Set("Authorization", "Bearer "+jwt)
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", "Surn-Panel")
		resp, err := client.Do(req)
		if err != nil {
			return "", "", "", err
		}
		defer func() { _ = resp.Body.Close() }()
		if resp.StatusCode >= 300 {
			return "", "", "", fmt.Errorf("HTTP %d", resp.StatusCode)
		}
		var installs []struct {
			ID      int64 `json:"id"`
			Account struct {
				Login string `json:"login"`
			} `json:"account"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&installs); err != nil {
			return "", "", "", err
		}
		if len(installs) == 0 {
			return "", "", "", fmt.Errorf("GitHub App is not installed on any account yet")
		}
		installationID = strconv.FormatInt(installs[0].ID, 10)
		account = installs[0].Account.Login
		cur.InstallationID = installationID
		if account != "" && cur.Account == "" {
			cur.Account = account
		}
		_ = s.store.UpdateGitHubIntegration(ctx, cur)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cur.APIURL+"/app/installations/"+url.PathEscape(installationID)+"/access_tokens", nil)
	if err != nil {
		return "", installationID, account, err
	}
	req.Header.Set("Authorization", "Bearer "+jwt)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn-Panel")
	resp, err := client.Do(req)
	if err != nil {
		return "", installationID, account, err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode >= 300 {
		return "", installationID, account, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var tok struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&tok); err != nil || tok.Token == "" {
		return "", installationID, account, fmt.Errorf("empty installation token")
	}
	return tok.Token, installationID, account, nil
}

func (s *server) testGitHubIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.GitHubIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	tokenBytes, err := auth.Unseal(s.dataDir, "github:token", cur.SealedToken)
	if err != nil {
		internalError(w, r, err)
		return
	}

	client := s.backupHooks.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	now := time.Now().Unix()

	if isGitHubAppKey(cur, tokenBytes) {
		_, _, account, err := s.githubAppInstallationToken(r.Context(), client, cur, tokenBytes)
		if err != nil {
			_ = s.store.SetGitHubIntegrationStatus(r.Context(), id, "", err.Error(), now)
			writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "message": err.Error()})
			return
		}
		if account == "" {
			account = cur.Account
		}
		_ = s.store.SetGitHubIntegrationStatus(r.Context(), id, account, "ok", now)
		s.audit(r, "integration.github.test", strconv.FormatInt(id, 10), account)
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"account": account,
			"status":  "ok",
		})
		return
	}

	bearer := strings.TrimSpace(string(tokenBytes))
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, cur.APIURL+"/user", nil)
	if err != nil {
		internalError(w, r, err)
		return
	}
	req.Header.Set("Authorization", "Bearer "+bearer)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn-Panel")

	resp, err := client.Do(req)
	if err != nil {
		_ = s.store.SetGitHubIntegrationStatus(r.Context(), id, "", err.Error(), now)
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode >= 300 {
		msg := fmt.Sprintf("HTTP %d", resp.StatusCode)
		_ = s.store.SetGitHubIntegrationStatus(r.Context(), id, "", msg, now)
		writeJSON(w, http.StatusBadGateway, map[string]any{"ok": false, "message": msg})
		return
	}

	var user struct {
		Login string `json:"login"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&user)
	_ = s.store.SetGitHubIntegrationStatus(r.Context(), id, user.Login, "ok", now)
	s.audit(r, "integration.github.test", strconv.FormatInt(id, 10), user.Login)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"account": user.Login,
		"status":  "ok",
	})
}

func (s *server) githubReposHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.GitHubIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	tokenBytes, err := auth.Unseal(s.dataDir, "github:token", cur.SealedToken)
	if err != nil {
		internalError(w, r, err)
		return
	}
	client := s.backupHooks.Client
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}

	type rawRepo struct {
		ID            int64  `json:"id"`
		FullName      string `json:"full_name"`
		Private       bool   `json:"private"`
		DefaultBranch string `json:"default_branch"`
		CloneURL      string `json:"clone_url"`
		SSHURL        string `json:"ssh_url"`
	}
	const githubRepoPageSize = 100
	const githubRepoMaxPages = 100

	var repos []rawRepo
	if isGitHubAppKey(cur, tokenBytes) {
		instToken, _, _, err := s.githubAppInstallationToken(r.Context(), client, cur, tokenBytes)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
			return
		}
		for page := 1; page <= githubRepoMaxPages; page++ {
			req, err := http.NewRequestWithContext(r.Context(), http.MethodGet,
				fmt.Sprintf("%s/installation/repositories?per_page=%d&page=%d", cur.APIURL, githubRepoPageSize, page), nil)
			if err != nil {
				internalError(w, r, err)
				return
			}
			req.Header.Set("Authorization", "Bearer "+instToken)
			req.Header.Set("Accept", "application/vnd.github+json")
			req.Header.Set("User-Agent", "Surn-Panel")
			resp, err := client.Do(req)
			if err != nil || resp.StatusCode >= 300 {
				if resp != nil {
					_ = resp.Body.Close()
				}
				writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
				return
			}
			var payload struct {
				Repositories []rawRepo `json:"repositories"`
			}
			err = json.NewDecoder(resp.Body).Decode(&payload)
			_ = resp.Body.Close()
			if err != nil {
				writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
				return
			}
			repos = append(repos, payload.Repositories...)
			if len(payload.Repositories) < githubRepoPageSize {
				break
			}
		}
	} else {
		for page := 1; page <= githubRepoMaxPages; page++ {
			req, err := http.NewRequestWithContext(r.Context(), http.MethodGet,
				fmt.Sprintf("%s/user/repos?per_page=%d&sort=updated&page=%d", cur.APIURL, githubRepoPageSize, page), nil)
			if err != nil {
				internalError(w, r, err)
				return
			}
			req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(tokenBytes)))
			req.Header.Set("Accept", "application/vnd.github+json")
			req.Header.Set("User-Agent", "Surn-Panel")
			resp, err := client.Do(req)
			if err != nil || resp.StatusCode >= 300 {
				if resp != nil {
					_ = resp.Body.Close()
				}
				writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
				return
			}
			var pageRepos []rawRepo
			err = json.NewDecoder(resp.Body).Decode(&pageRepos)
			_ = resp.Body.Close()
			if err != nil {
				writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
				return
			}
			repos = append(repos, pageRepos...)
			if len(pageRepos) < githubRepoPageSize {
				break
			}
		}
	}

	type repoOut struct {
		ID            int64  `json:"id"`
		FullName      string `json:"fullName"`
		Private       bool   `json:"private"`
		DefaultBranch string `json:"defaultBranch"`
		CloneURL      string `json:"cloneUrl"`
		SSHURL        string `json:"sshUrl"`
	}
	out := make([]repoOut, 0, len(repos))
	for _, rp := range repos {
		out = append(out, repoOut{
			ID:            rp.ID,
			FullName:      rp.FullName,
			Private:       rp.Private,
			DefaultBranch: rp.DefaultBranch,
			CloneURL:      rp.CloneURL,
			SSHURL:        rp.SSHURL,
		})
	}
	writeJSON(w, http.StatusOK, out)
}

func normalizeRepoURL(raw string) string {
	s := strings.TrimSpace(strings.ToLower(raw))
	s = strings.TrimRight(s, "/")
	s = strings.TrimSuffix(s, ".git")
	if strings.HasPrefix(s, "git@") {
		if rest, ok := strings.CutPrefix(s, "git@"); ok {
			if host, path, ok2 := strings.Cut(rest, ":"); ok2 {
				return host + "/" + strings.TrimLeft(path, "/")
			}
		}
	}
	if u, err := url.Parse(s); err == nil && u.Host != "" {
		return u.Host + "/" + strings.TrimLeft(u.Path, "/")
	}
	return s
}

func (s *server) githubWebhookHandler(w http.ResponseWriter, r *http.Request) {
	key := s.clientKey(r)
	if ok, retry := s.webhooks.Allowed(key); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
		writeJSON(w, http.StatusTooManyRequests, errorBody{Error: problem.TooManyAttempts, Minutes: int(math.Ceil(retry.Minutes()))})
		return
	}

	conn := http.NewResponseController(w)
	_ = conn.SetReadDeadline(time.Now().Add(s.bodyTimeout))
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWebhookBody))
	_ = conn.SetReadDeadline(time.Time{})
	if err != nil {
		writeError(w, http.StatusBadRequest, problem.RequestUnreadable)
		return
	}

	integrations, err := s.store.GitHubIntegrations(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	verified := false
	for _, gh := range integrations {
		if len(gh.WebhookSecret) == 0 {
			continue
		}
		sec, err := auth.Unseal(s.dataDir, "github:webhook", gh.WebhookSecret)
		if err == nil && verifyWebhookRequest(r, body, string(sec)) {
			verified = true
			break
		}
	}
	if !verified {
		s.webhooks.Fail(key)
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "invalid_signature"})
		return
	}
	s.webhooks.Reset(key)

	event := webhookEventName(r)
	if event == "ping" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ping"})
		return
	}
	if !isPushEvent(event) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ignored"})
		return
	}
	pushedBranch, deleted, isTag := parseWebhookPush(body)
	if deleted || isTag {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ignored"})
		return
	}

	var payload struct {
		Repository struct {
			CloneURL string `json:"clone_url"`
			HTMLURL  string `json:"html_url"`
			SSHURL   string `json:"ssh_url"`
		} `json:"repository"`
	}
	_ = json.Unmarshal(body, &payload)
	candidates := map[string]bool{}
	for _, u := range []string{payload.Repository.CloneURL, payload.Repository.HTMLURL, payload.Repository.SSHURL} {
		if n := normalizeRepoURL(u); n != "" {
			candidates[n] = true
		}
	}
	if len(candidates) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "triggered": 0})
		return
	}

	projects, err := s.store.Projects(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	var deploymentIDs []int64
	for _, p := range projects {
		for _, env := range p.Environments {
			apps, err := s.store.Apps(r.Context(), env.ID)
			if err != nil {
				internalError(w, r, err)
				return
			}
			for _, app := range apps {
				if !candidates[normalizeRepoURL(app.Repo)] {
					continue
				}
				if app.Branch != "" && pushedBranch != "" && app.Branch != pushedBranch {
					continue
				}
				dep, err := s.deploys.Deploy(r.Context(), app.ID)
				if err != nil {
					continue
				}
				_ = s.store.RecordWebhookTrigger(r.Context(), app.ID, "triggered", "github:"+pushedBranch)
				s.audit(r, "webhook.github.trigger", strconv.FormatInt(app.ID, 10), pushedBranch)
				deploymentIDs = append(deploymentIDs, dep.ID)
			}
		}
	}

	writeJSON(w, http.StatusAccepted, map[string]any{
		"ok":            true,
		"triggered":     len(deploymentIDs),
		"deploymentIds": deploymentIDs,
	})
}
