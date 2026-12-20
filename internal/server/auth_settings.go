package server

import (
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/store"
)

type providerSpec struct {
	id              string
	extraMode       string // "", "url_req", "url_opt", "tenant", "domain"
	defaultScopes   string
	defaultVerified bool
}

var oauthProviders = []providerSpec{
	{id: "oidc", extraMode: "url_req", defaultScopes: "openid email profile", defaultVerified: true},
	{id: "authentik", extraMode: "url_req", defaultVerified: false},
	{id: "azure", extraMode: "tenant", defaultVerified: true},
	{id: "bitbucket", defaultVerified: true},
	{id: "clerk", extraMode: "url_req", defaultVerified: true},
	{id: "discord", defaultVerified: true},
	{id: "github", defaultVerified: true},
	{id: "gitlab", extraMode: "url_opt", defaultVerified: true},
	{id: "google", extraMode: "domain", defaultVerified: true},
	{id: "infomaniak", defaultVerified: true},
	{id: "zitadel", extraMode: "url_req", defaultVerified: true},
}

func findProviderSpec(id string) (providerSpec, bool) {
	for _, s := range oauthProviders {
		if s.id == id {
			return s, true
		}
	}
	return providerSpec{}, false
}

type oauthProviderView struct {
	Provider        string `json:"provider"`
	Enabled         bool   `json:"enabled"`
	ClientID        string `json:"clientId"`
	HasSecret       bool   `json:"hasSecret"`
	ExtraURL        string `json:"extraUrl"`
	Scopes          string `json:"scopes"`
	ClockSkew       int    `json:"clockSkew"`
	ButtonLabel     string `json:"buttonLabel"`
	AllowCreate     bool   `json:"allowCreate"`
	UsePKCE         bool   `json:"usePkce"`
	RequireVerified bool   `json:"requireVerified"`
	AutoJoin        bool   `json:"autoJoin"`
	UpdatedAt       int64  `json:"updatedAt"`
}

func makeProviderView(spec providerSpec, stored store.OAuthProvider, hasStored bool) oauthProviderView {
	if !hasStored {
		return oauthProviderView{
			Provider:        spec.id,
			Scopes:          spec.defaultScopes,
			ClockSkew:       60,
			AllowCreate:     true,
			UsePKCE:         true,
			RequireVerified: spec.defaultVerified,
		}
	}
	scopes := stored.Scopes
	if scopes == "" && spec.defaultScopes != "" {
		scopes = spec.defaultScopes
	}
	return oauthProviderView{
		Provider:        spec.id,
		Enabled:         stored.Enabled,
		ClientID:        stored.ClientID,
		HasSecret:       len(stored.SealedSecret) > 0,
		ExtraURL:        stored.ExtraURL,
		Scopes:          scopes,
		ClockSkew:       stored.ClockSkew,
		ButtonLabel:     stored.ButtonLabel,
		AllowCreate:     stored.AllowCreate,
		UsePKCE:         stored.UsePKCE,
		RequireVerified: stored.RequireVerified,
		AutoJoin:        stored.AutoJoin,
		UpdatedAt:       stored.UpdatedAt,
	}
}

func (s *server) authSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	global, err := s.store.AuthSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	rows, err := s.store.OAuthProviders(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	list := make([]oauthProviderView, 0, len(oauthProviders))
	for _, spec := range oauthProviders {
		row, ok := rows[spec.id]
		list = append(list, makeProviderView(spec, row, ok))
	}
	s.reply(w, r, http.StatusOK, map[string]any{
		"disablePasswordOnOAuth": global.DisablePasswordOnOAuth,
		"updatedAt":              global.UpdatedAt,
		"providers":              list,
	}, nil)
}

func (s *server) saveAuthSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct {
		DisablePasswordOnOAuth bool `json:"disablePasswordOnOAuth"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	saved, err := s.store.SaveAuthSettings(r.Context(), in.DisablePasswordOnOAuth, time.Now())
	if err == nil {
		s.audit(r, "settings.authentication.policy", "", "")
	}
	s.reply(w, r, http.StatusOK, saved, err)
}

func (s *server) saveOAuthProvider(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	spec, ok := findProviderSpec(r.PathValue("provider"))
	if !ok {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	var in struct {
		Enabled         bool   `json:"enabled"`
		ClientID        string `json:"clientId"`
		ClientSecret    string `json:"clientSecret"`
		ExtraURL        string `json:"extraUrl"`
		Scopes          string `json:"scopes"`
		ClockSkew       int    `json:"clockSkew"`
		ButtonLabel     string `json:"buttonLabel"`
		AllowCreate     bool   `json:"allowCreate"`
		UsePKCE         bool   `json:"usePkce"`
		RequireVerified bool   `json:"requireVerified"`
		AutoJoin        bool   `json:"autoJoin"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}

	existing, err := s.store.OAuthProvider(r.Context(), spec.id)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	hasExistingSecret := err == nil && len(existing.SealedSecret) > 0

	in.ClientID = strings.TrimSpace(in.ClientID)
	in.ClientSecret = strings.TrimSpace(in.ClientSecret)
	in.ExtraURL = strings.TrimSpace(in.ExtraURL)
	in.Scopes = strings.TrimSpace(in.Scopes)
	in.ButtonLabel = strings.TrimSpace(in.ButtonLabel)

	fields := map[string]problem.Code{}
	if in.Enabled && in.ClientID == "" {
		fields["clientId"] = problem.ClientIDMissing
	}
	if in.Enabled && in.ClientSecret == "" && !hasExistingSecret {
		fields["clientSecret"] = problem.ClientSecretMissing
	}

	switch spec.extraMode {
	case "url_req":
		if in.Enabled && in.ExtraURL == "" {
			fields["extraUrl"] = problem.PanelURLInvalid
		} else if in.ExtraURL != "" {
			u, parseErr := url.Parse(in.ExtraURL)
			if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				fields["extraUrl"] = problem.PanelURLInvalid
			} else {
				in.ExtraURL = strings.TrimRight(u.String(), "/")
			}
		}
	case "url_opt":
		if in.ExtraURL != "" {
			u, parseErr := url.Parse(in.ExtraURL)
			if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				fields["extraUrl"] = problem.PanelURLInvalid
			} else {
				in.ExtraURL = strings.TrimRight(u.String(), "/")
			}
		}
	case "tenant":
		if in.Enabled && in.ExtraURL == "" {
			fields["extraUrl"] = problem.TenantInvalid
		} else if in.ExtraURL != "" && strings.ContainsAny(in.ExtraURL, " \t/\\") {
			fields["extraUrl"] = problem.TenantInvalid
		}
	case "domain":
		if in.ExtraURL != "" && !validTargetHost(in.ExtraURL) {
			fields["extraUrl"] = problem.DomainInvalid
		}
	}

	if spec.id == "oidc" {
		if in.ClockSkew < 0 || in.ClockSkew > 3600 {
			fields["clockSkew"] = problem.ClockSkewInvalid
		}
		if in.Scopes == "" {
			in.Scopes = spec.defaultScopes
		}
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealed := existing.SealedSecret
	if in.ClientSecret != "" {
		sealed, err = auth.Seal(s.dataDir, "oauth:"+spec.id, []byte(in.ClientSecret))
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
	}

	saved, err := s.store.SaveOAuthProvider(r.Context(), store.OAuthProvider{
		Provider:        spec.id,
		Enabled:         in.Enabled,
		ClientID:        in.ClientID,
		SealedSecret:    sealed,
		ExtraURL:        in.ExtraURL,
		Scopes:          in.Scopes,
		ClockSkew:       in.ClockSkew,
		ButtonLabel:     in.ButtonLabel,
		AllowCreate:     in.AllowCreate,
		UsePKCE:         in.UsePKCE,
		RequireVerified: in.RequireVerified,
		AutoJoin:        in.AutoJoin,
	}, time.Now())
	if err == nil {
		s.audit(r, "settings.authentication.provider", spec.id, "")
	}
	s.reply(w, r, http.StatusOK, makeProviderView(spec, saved, true), err)
}

func (s *server) oauthProviderSecret(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	spec, ok := findProviderSpec(r.PathValue("provider"))
	if !ok {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	row, err := s.store.OAuthProvider(r.Context(), spec.id)
	if errors.Is(err, store.ErrNotFound) || len(row.SealedSecret) == 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	plain, err := auth.Unseal(s.dataDir, "oauth:"+spec.id, row.SealedSecret)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"clientSecret": string(plain)}, nil)
}
