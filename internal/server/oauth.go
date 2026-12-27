package server

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/store"
)

const oauthStateCookie = "surn_oauth"

var oauthLabels = map[string]string{
	"oidc":       "OpenID Connect",
	"authentik":  "Authentik",
	"azure":      "Azure",
	"bitbucket":  "Bitbucket",
	"clerk":      "Clerk",
	"discord":    "Discord",
	"github":     "GitHub",
	"gitlab":     "GitLab",
	"google":     "Google",
	"infomaniak": "Infomaniak",
	"zitadel":    "Zitadel",
}

type providerEndpoints struct {
	authURL  string
	tokenURL string
	userURL  string
	scopes   string
}

type oauthStatePayload struct {
	ReturnTo  string `json:"returnTo,omitempty"`
	State     string `json:"state"`
	Provider  string `json:"provider"`
	Verifier  string `json:"verifier"`
	ExpiresAt int64  `json:"expiresAt"`
}

func (s *server) publicAuthProviders(w http.ResponseWriter, r *http.Request) {
	team, err := s.store.TeamSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	global, err := s.store.AuthSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if team.TwoFactorPolicy == "required" {
		writeJSON(w, http.StatusOK, map[string]any{"disablePasswordOnOAuth": global.DisablePasswordOnOAuth, "providers": []any{}})
		return
	}
	rows, err := s.store.OAuthProviders(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}

	type item struct {
		Provider    string `json:"provider"`
		Label       string `json:"label"`
		ButtonLabel string `json:"buttonLabel"`
	}
	list := make([]item, 0)
	for _, spec := range oauthProviders {
		row, ok := rows[spec.id]
		if !ok || !row.Enabled || row.ClientID == "" || len(row.SealedSecret) == 0 {
			continue
		}
		list = append(list, item{
			Provider:    spec.id,
			Label:       oauthLabels[spec.id],
			ButtonLabel: row.ButtonLabel,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"disablePasswordOnOAuth": global.DisablePasswordOnOAuth,
		"providers":              list,
	})
}

func (s *server) oauthStart(w http.ResponseWriter, r *http.Request) {
	spec, ok := findProviderSpec(r.PathValue("provider"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	row, err := s.store.OAuthProvider(r.Context(), spec.id)
	if errors.Is(err, store.ErrNotFound) || !row.Enabled || row.ClientID == "" || len(row.SealedSecret) == 0 {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}

	ep, err := s.resolveOAuthEndpoints(r.Context(), spec.id, row)
	if err != nil {
		http.Redirect(w, r, "/login?oauthError=oauth_failed", http.StatusFound)
		return
	}

	state := randomToken(24)
	verifier := ""
	if row.UsePKCE || spec.id == "oidc" {
		verifier = randomToken(32)
	}
	sealedState, err := sealState(s.dataDir, oauthStatePayload{
		State:     state,
		ReturnTo:  addonReturnPath(r.URL.Query().Get("redirect")),
		Provider:  spec.id,
		Verifier:  verifier,
		ExpiresAt: time.Now().Add(10 * time.Minute).Unix(),
	})
	if err != nil {
		internalError(w, r, err)
		return
	}

	http.SetCookie(w, &http.Cookie{
		Name: oauthStateCookie, Value: sealedState, Path: "/", MaxAge: 600,
		HttpOnly: true, Secure: s.isHTTPS(r), SameSite: http.SameSiteLaxMode,
	})

	u, err := url.Parse(ep.authURL)
	if err != nil || !validOAuthEndpoint(ep.authURL) {
		http.Redirect(w, r, "/login?oauthError=oauth_failed", http.StatusFound)
		return
	}
	q := u.Query()
	q.Set("client_id", row.ClientID)
	q.Set("redirect_uri", s.oauthCallbackURL(r, spec.id))
	q.Set("response_type", "code")
	q.Set("state", state)
	if ep.scopes != "" {
		q.Set("scope", ep.scopes)
	}
	if verifier != "" {
		sum := sha256.Sum256([]byte(verifier))
		q.Set("code_challenge", base64.RawURLEncoding.EncodeToString(sum[:]))
		q.Set("code_challenge_method", "S256")
	}
	if spec.id == "google" && row.ExtraURL != "" {
		q.Set("hd", row.ExtraURL)
	}
	u.RawQuery = q.Encode()
	http.Redirect(w, r, u.String(), http.StatusFound)
}

func (s *server) oauthCallback(w http.ResponseWriter, r *http.Request) {
	fail := func(code problem.Code) {
		http.Redirect(w, r, "/login?oauthError="+string(code), http.StatusFound)
	}

	spec, ok := findProviderSpec(r.PathValue("provider"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name: oauthStateCookie, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: s.isHTTPS(r), SameSite: http.SameSiteLaxMode,
	})

	if r.URL.Query().Get("error") != "" {
		fail(problem.OAuthFailed)
		return
	}

	cookie, err := r.Cookie(oauthStateCookie)
	if err != nil {
		fail(problem.OAuthFailed)
		return
	}
	st, err := unsealState(s.dataDir, cookie.Value)
	if err != nil || st.Provider != spec.id || time.Now().Unix() > st.ExpiresAt {
		fail(problem.OAuthFailed)
		return
	}
	gotState := r.URL.Query().Get("state")
	if subtle.ConstantTimeCompare([]byte(gotState), []byte(st.State)) != 1 {
		fail(problem.OAuthFailed)
		return
	}

	code := r.URL.Query().Get("code")
	if code == "" {
		fail(problem.OAuthFailed)
		return
	}

	row, err := s.store.OAuthProvider(r.Context(), spec.id)
	if err != nil || !row.Enabled || row.ClientID == "" || len(row.SealedSecret) == 0 {
		fail(problem.OAuthFailed)
		return
	}
	secretBytes, err := auth.Unseal(s.dataDir, "oauth:"+spec.id, row.SealedSecret)
	if err != nil {
		fail(problem.OAuthFailed)
		return
	}

	ep, err := s.resolveOAuthEndpoints(r.Context(), spec.id, row)
	if err != nil {
		fail(problem.OAuthFailed)
		return
	}

	accessToken, err := s.exchangeOAuthCode(r.Context(), ep.tokenURL, row.ClientID, string(secretBytes), code, s.oauthCallbackURL(r, spec.id), st.Verifier)
	if err != nil {
		fail(problem.OAuthFailed)
		return
	}

	email, verified, err := s.fetchOAuthUser(r.Context(), spec.id, ep.userURL, accessToken)
	if err != nil || email == "" {
		fail(problem.OAuthFailed)
		return
	}
	if row.RequireVerified && !verified {
		fail(problem.OAuthFailed)
		return
	}
	if spec.id == "google" && row.ExtraURL != "" && !strings.HasSuffix(strings.ToLower(email), "@"+strings.ToLower(row.ExtraURL)) {
		fail(problem.LoginWrong)
		return
	}

	admin, err := s.store.Admin(r.Context())
	if err != nil || !strings.EqualFold(admin.Email, email) {
		fail(problem.LoginWrong)
		return
	}
	team, err := s.store.TeamSettings(r.Context())
	if err != nil {
		fail(problem.Internal)
		return
	}
	if team.TwoFactorPolicy == "required" {
		fail(problem.TwoFactorRequired)
		return
	}

	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		fail(problem.Internal)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.CreateSessionWithMeta(r.Context(), hashToken(token), time.Now().Add(sessionLife), s.clientKey(r), r.UserAgent()); err != nil {
		fail(problem.Internal)
		return
	}
	setCookie(w, s.isHTTPS(r), token, int(sessionLife.Seconds()))
	s.audit(r, "auth.oauth.login", spec.id, email)
	target := addonReturnPath(st.ReturnTo)
	if target == "" {
		target = "/"
	}
	http.Redirect(w, r, target, http.StatusFound)
}

func (s *server) oauthHTTPClient() *http.Client {
	if s.oauthClient != nil {
		return s.oauthClient
	}
	return &http.Client{Timeout: 8 * time.Second}
}

func (s *server) oauthCallbackURL(r *http.Request, provider string) string {
	gen, err := s.store.GeneralSettings(r.Context())
	base := ""
	if err == nil && gen.PanelURL != "" {
		base = strings.TrimRight(gen.PanelURL, "/")
	} else if s.trustedOrigin != "" {
		base = strings.TrimRight(s.trustedOrigin, "/")
	} else {
		scheme := "http"
		if s.isHTTPS(r) {
			scheme = "https"
		}
		base = fmt.Sprintf("%s://%s", scheme, r.Host)
	}
	return fmt.Sprintf("%s/auth/%s/callback", base, provider)
}

func (s *server) resolveOAuthEndpoints(ctx context.Context, id string, row store.OAuthProvider) (providerEndpoints, error) {
	base := strings.TrimRight(row.ExtraURL, "/")
	switch id {
	case "github":
		return providerEndpoints{
			authURL:  "https://github.com/login/oauth/authorize",
			tokenURL: "https://github.com/login/oauth/access_token",
			userURL:  "https://api.github.com/user",
			scopes:   "read:user user:email",
		}, nil
	case "google":
		return providerEndpoints{
			authURL:  "https://accounts.google.com/o/oauth2/v2/auth",
			tokenURL: "https://oauth2.googleapis.com/token",
			userURL:  "https://openidconnect.googleapis.com/v1/userinfo",
			scopes:   "openid email profile",
		}, nil
	case "discord":
		return providerEndpoints{
			authURL:  "https://discord.com/api/oauth2/authorize",
			tokenURL: "https://discord.com/api/oauth2/token",
			userURL:  "https://discord.com/api/users/@me",
			scopes:   "identify email",
		}, nil
	case "gitlab":
		if base == "" {
			base = "https://gitlab.com"
		}
		return providerEndpoints{
			authURL:  base + "/oauth/authorize",
			tokenURL: base + "/oauth/token",
			userURL:  base + "/api/v4/user",
			scopes:   "read_user",
		}, nil
	case "bitbucket":
		return providerEndpoints{
			authURL:  "https://bitbucket.org/site/oauth2/authorize",
			tokenURL: "https://bitbucket.org/site/oauth2/access_token",
			userURL:  "https://api.bitbucket.org/2.0/user",
			scopes:   "account email",
		}, nil
	case "azure":
		tenant := row.ExtraURL
		if tenant == "" {
			tenant = "common"
		}
		return providerEndpoints{
			authURL:  fmt.Sprintf("https://login.microsoftonline.com/%s/oauth2/v2.0/authorize", url.PathEscape(tenant)),
			tokenURL: fmt.Sprintf("https://login.microsoftonline.com/%s/oauth2/v2.0/token", url.PathEscape(tenant)),
			userURL:  "https://graph.microsoft.com/oidc/userinfo",
			scopes:   "openid email profile",
		}, nil
	case "authentik":
		return providerEndpoints{
			authURL:  base + "/application/o/authorize/",
			tokenURL: base + "/application/o/token/",
			userURL:  base + "/application/o/userinfo/",
			scopes:   "openid email profile",
		}, nil
	case "clerk":
		return providerEndpoints{
			authURL:  base + "/oauth/authorize",
			tokenURL: base + "/oauth/token",
			userURL:  base + "/oauth/userinfo",
			scopes:   "openid email profile",
		}, nil
	case "infomaniak":
		return providerEndpoints{
			authURL:  "https://login.infomaniak.com/authorize",
			tokenURL: "https://login.infomaniak.com/token",
			userURL:  "https://login.infomaniak.com/oauth2/userinfo",
			scopes:   "openid email profile",
		}, nil
	case "zitadel":
		return providerEndpoints{
			authURL:  base + "/oauth/v2/authorize",
			tokenURL: base + "/oauth/v2/token",
			userURL:  base + "/oidc/v1/userinfo",
			scopes:   "openid email profile",
		}, nil
	case "oidc":
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"/.well-known/openid-configuration", nil)
		if err != nil {
			return providerEndpoints{}, err
		}
		resp, err := s.oauthHTTPClient().Do(req)
		if err != nil {
			return providerEndpoints{}, err
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return providerEndpoints{}, fmt.Errorf("discovery status %d", resp.StatusCode)
		}
		var doc struct {
			AuthorizationEndpoint string `json:"authorization_endpoint"`
			TokenEndpoint         string `json:"token_endpoint"`
			UserinfoEndpoint      string `json:"userinfo_endpoint"`
		}
		if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&doc); err != nil {
			return providerEndpoints{}, err
		}
		if !validOAuthEndpoint(doc.AuthorizationEndpoint) || !validOAuthEndpoint(doc.TokenEndpoint) || !validOAuthEndpoint(doc.UserinfoEndpoint) {
			return providerEndpoints{}, errors.New("incomplete oidc discovery")
		}
		scopes := row.Scopes
		if scopes == "" {
			scopes = "openid email profile"
		}
		return providerEndpoints{
			authURL:  doc.AuthorizationEndpoint,
			tokenURL: doc.TokenEndpoint,
			userURL:  doc.UserinfoEndpoint,
			scopes:   scopes,
		}, nil
	default:
		return providerEndpoints{}, errors.New("unknown provider")
	}
}

func validOAuthEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != "" && u.Hostname() != "" && u.User == nil && u.Fragment == ""
}

func (s *server) exchangeOAuthCode(ctx context.Context, tokenURL, clientID, clientSecret, code, redirectURI, verifier string) (string, error) {
	form := url.Values{
		"grant_type":    {"authorization_code"},
		"client_id":     {clientID},
		"client_secret": {clientSecret},
		"code":          {code},
		"redirect_uri":  {redirectURI},
	}
	if verifier != "" {
		form.Set("code_verifier", verifier)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")
	resp, err := s.oauthHTTPClient().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("token status %d", resp.StatusCode)
	}
	var res struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&res); err != nil {
		return "", err
	}
	if res.AccessToken == "" {
		return "", errors.New("empty access token")
	}
	return res.AccessToken, nil
}

func (s *server) fetchOAuthUser(ctx context.Context, id, userURL, token string) (string, bool, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, userURL, nil)
	if err != nil {
		return "", false, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	resp, err := s.oauthHTTPClient().Do(req)
	if err != nil {
		return "", false, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", false, fmt.Errorf("userinfo status %d", resp.StatusCode)
	}
	var u struct {
		Email         string `json:"email"`
		EmailVerified any    `json:"email_verified"`
		Verified      bool   `json:"verified"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&u); err != nil {
		return "", false, err
	}
	verified := u.Verified
	if b, ok := u.EmailVerified.(bool); ok && b {
		verified = true
	}
	if id == "github" && (u.Email == "" || !verified) {
		if ghEmail, ghVerified, ok := s.fetchGitHubPrimaryEmail(ctx, userURL, token); ok {
			return ghEmail, ghVerified, nil
		}
	}
	if id == "gitlab" || id == "bitbucket" {
		verified = u.Email != ""
	}
	return u.Email, verified, nil
}

func (s *server) fetchGitHubPrimaryEmail(ctx context.Context, userURL, token string) (string, bool, bool) {
	emailsURL := strings.TrimSuffix(userURL, "/user") + "/user/emails"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, emailsURL, nil)
	if err != nil {
		return "", false, false
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	resp, err := s.oauthHTTPClient().Do(req)
	if err != nil || resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if resp != nil {
			resp.Body.Close()
		}
		return "", false, false
	}
	defer resp.Body.Close()
	var items []struct {
		Email    string `json:"email"`
		Primary  bool   `json:"primary"`
		Verified bool   `json:"verified"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 256<<10)).Decode(&items); err != nil {
		return "", false, false
	}
	for _, item := range items {
		if item.Primary {
			return item.Email, item.Verified, true
		}
	}
	return "", false, false
}

func randomToken(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func sealState(dataDir string, p oauthStatePayload) (string, error) {
	raw, err := json.Marshal(p)
	if err != nil {
		return "", err
	}
	sealed, err := auth.Seal(dataDir, "oauth_state", raw)
	if err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(sealed), nil
}

func unsealState(dataDir, encoded string) (oauthStatePayload, error) {
	sealed, err := base64.RawURLEncoding.DecodeString(encoded)
	if err != nil {
		return oauthStatePayload{}, err
	}
	plain, err := auth.Unseal(dataDir, "oauth_state", sealed)
	if err != nil {
		return oauthStatePayload{}, err
	}
	var p oauthStatePayload
	err = json.Unmarshal(plain, &p)
	return p, err
}
