package server

import (
	"crypto/rand"
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"
	"time"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type apiKeysResponse struct {
	Keys      []store.APIKey `json:"keys"`
	APIAccess bool           `json:"apiAccess"`
}

type createAPIKeyResponse struct {
	Key   store.APIKey `json:"key"`
	Token string       `json:"token"`
}

func (s *server) apiKeysHandler(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.APIKeys(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	adv, err := s.store.AdvancedSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, apiKeysResponse{
		Keys:      list,
		APIAccess: adv.APIAccess == "enabled",
	})
}

func (s *server) createAPIKeyHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name          string `json:"name"`
		Scopes        string `json:"scopes"`
		ExpiresInDays int    `json:"expiresInDays"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	scopes := strings.TrimSpace(in.Scopes)
	if scopes == "" {
		scopes = "read"
	}
	switch scopes {
	case "read", "write", "deploy", "admin":
	default:
		fieldError(w, "scopes", problem.FormInvalid)
		return
	}
	if in.ExpiresInDays < 0 || in.ExpiresInDays > 3650 {
		fieldError(w, "expiresInDays", problem.FormInvalid)
		return
	}
	var expiresAt int64
	if in.ExpiresInDays > 0 {
		expiresAt = time.Now().Add(time.Duration(in.ExpiresInDays) * 24 * time.Hour).Unix()
	}

	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		internalError(w, r, err)
		return
	}
	token := "surn_" + base64.RawURLEncoding.EncodeToString(raw)
	prefix := token[:12]

	k, err := s.store.CreateAPIKey(r.Context(), name, prefix, hashToken(token), scopes, expiresAt)
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "api_key.create", strconv.FormatInt(k.ID, 10), name)
	writeJSON(w, http.StatusCreated, createAPIKeyResponse{
		Key:   k,
		Token: token,
	})
}

func (s *server) deleteAPIKeyHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteAPIKey(r.Context(), id)
	if err == nil {
		s.audit(r, "api_key.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}
