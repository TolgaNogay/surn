package server

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) teamOverviewHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	cfg, err := s.store.TeamSettings(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	admin, err := s.store.Admin(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	tf, _ := s.store.TwoFactor(ctx)
	owner := store.TeamMember{
		ID:        0,
		Name:      admin.FullName,
		Email:     admin.Email,
		Role:      "owner",
		TwoFactor: len(tf.Secret) > 0,
		IsOwner:   true,
		CreatedAt: admin.CreatedAt.Unix(),
	}
	others, err := s.store.TeamMembers(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	members := append([]store.TeamMember{owner}, others...)
	invites, err := s.store.TeamInvites(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	emailCfg, _ := s.store.EmailSettings(ctx)
	emailConfigured := emailCfg.DeliveryMode == "resend" || emailCfg.DeliveryMode == "smtp"
	s.reply(w, r, http.StatusOK, map[string]any{
		"team":            cfg,
		"members":         members,
		"invites":         invites,
		"emailConfigured": emailConfigured,
	}, nil)
}

func (s *server) saveTeamHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name            string `json:"name"`
		Description     string `json:"description"`
		MCPEnabled      *bool  `json:"mcpEnabled"`
		BuildFallback   string `json:"buildFallback"`
		TwoFactorPolicy string `json:"twoFactorPolicy"`
		ScanNewServers  *bool  `json:"scanNewServers"`
		ScanBlockPolicy string `json:"scanBlockPolicy"`
		ScanFailPolicy  string `json:"scanFailPolicy"`
		ScanCountMedium string `json:"scanCountMedium"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	cur, err := s.store.TeamSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	fields := map[string]problem.Code{}
	if in.Name != "" {
		var wrong problem.Code
		if cur.Name, wrong = project.CleanName(in.Name); wrong != "" {
			fields["name"] = wrong
		}
	}
	if in.Description != "" || in.Name != "" {
		var wrong problem.Code
		if cur.Description, wrong = project.CleanDescription(in.Description); wrong != "" {
			fields["description"] = wrong
		}
	}
	if in.MCPEnabled != nil {
		cur.MCPEnabled = *in.MCPEnabled
	}
	if in.BuildFallback != "" {
		if in.BuildFallback != "deployment" && in.BuildFallback != "dedicated" && in.BuildFallback != "disabled" {
			fields["buildFallback"] = problem.FormInvalid
		} else {
			cur.BuildFallback = in.BuildFallback
		}
	}
	if in.TwoFactorPolicy != "" {
		if in.TwoFactorPolicy != "optional" && in.TwoFactorPolicy != "required" {
			fields["twoFactorPolicy"] = problem.FormInvalid
		} else {
			if in.TwoFactorPolicy == "required" {
				tf, err := s.store.TwoFactor(r.Context())
				if err != nil {
					internalError(w, r, err)
					return
				}
				if tf.Secret == nil {
					fields["twoFactorPolicy"] = problem.TwoFactorRequired
				} else {
					cur.TwoFactorPolicy = in.TwoFactorPolicy
				}
			} else {
				cur.TwoFactorPolicy = in.TwoFactorPolicy
			}
		}
	}
	if in.ScanNewServers != nil {
		cur.ScanNewServers = *in.ScanNewServers
	}
	for field, val := range map[string]*string{
		"scanBlockPolicy": &in.ScanBlockPolicy,
		"scanFailPolicy":  &in.ScanFailPolicy,
		"scanCountMedium": &in.ScanCountMedium,
	} {
		if *val == "" {
			continue
		}
		switch *val {
		case "default", "off", "on", "block", "ignore", "yes", "no":
		default:
			fields[field] = problem.FormInvalid
		}
	}
	if in.ScanBlockPolicy != "" {
		cur.ScanBlockPolicy = in.ScanBlockPolicy
	}
	if in.ScanFailPolicy != "" {
		cur.ScanFailPolicy = in.ScanFailPolicy
	}
	if in.ScanCountMedium != "" {
		cur.ScanCountMedium = in.ScanCountMedium
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	saved, err := s.store.SaveTeamSettings(r.Context(), cur, time.Now())
	if err == nil {
		s.audit(r, "team.update", "1", saved.Name)
	}
	s.reply(w, r, http.StatusOK, saved, err)
}

func (s *server) teamAvatarHandler(w http.ResponseWriter, r *http.Request) {
	data, err := s.store.TeamAvatar(r.Context())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, problem.PhotoMissing)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, no-cache")
	_, _ = w.Write(data)
}

func (s *server) setTeamAvatarHandler(w http.ResponseWriter, r *http.Request) {
	id, body, ok := s.readCleanedPhoto(w, r)
	if !ok {
		return
	}
	if err := s.store.SetTeamAvatar(r.Context(), id, body); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "team.avatar.update", "1", "")
	s.reply(w, r, http.StatusOK, map[string]string{"avatar": id}, nil)
}

func (s *server) deleteTeamAvatarHandler(w http.ResponseWriter, r *http.Request) {
	if err := s.store.SetTeamAvatar(r.Context(), "", nil); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "team.avatar.delete", "1", "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) createTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Email  string `json:"email"`
		Role   string `json:"role"`
		Scopes string `json:"scopes"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	fields := map[string]problem.Code{}
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if parsed, err := mail.ParseAddress(email); err != nil || parsed.Address != email || len(email) > 254 {
		fields["email"] = problem.EmailInvalid
	}
	role := strings.ToLower(strings.TrimSpace(in.Role))
	if role == "" {
		role = "member"
	}
	if role != "admin" && role != "member" {
		fields["role"] = problem.FormInvalid
	}
	scopes := strings.TrimSpace(in.Scopes)
	if scopes == "" {
		if role == "admin" {
			scopes = "team:admin, resources:write, team:read"
		} else {
			scopes = "team:read"
		}
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	inv, err := s.store.CreateTeamInvite(r.Context(), email, role, scopes, hex.EncodeToString(buf), time.Now())
	if err == nil {
		s.audit(r, "team.invite.create", email, role)
	}
	s.reply(w, r, http.StatusCreated, inv, err)
}

func (s *server) deleteTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteTeamInvite(r.Context(), id)
	if err == nil {
		s.audit(r, "team.invite.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) lookupTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if token == "" {
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	}
	inv, err := s.store.TeamInviteByToken(r.Context(), token, time.Now())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	cfg, _ := s.store.TeamSettings(r.Context())
	s.reply(w, r, http.StatusOK, map[string]any{
		"teamName":  cfg.Name,
		"email":     inv.Email,
		"role":      inv.Role,
		"scopes":    inv.Scopes,
		"expiresAt": inv.ExpiresAt,
	}, nil)
}

func (s *server) acceptTeamInviteHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token           string `json:"token"`
		Name            string `json:"name"`
		Username        string `json:"username"`
		Password        string `json:"password"`
		PasswordConfirm string `json:"passwordConfirm"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	token := strings.TrimSpace(in.Token)
	if token == "" {
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	}
	inv, err := s.store.TeamInviteByToken(r.Context(), token, time.Now())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	reg := auth.Registration{
		FullName:        in.Name,
		Username:        in.Username,
		Email:           inv.Email,
		Password:        in.Password,
		PasswordConfirm: in.PasswordConfirm,
	}
	form, fields := reg.Validate()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	s.hashing <- struct{}{}
	hash, err := auth.HashPassword(form.Password)
	<-s.hashing
	if err != nil {
		internalError(w, r, err)
		return
	}
	member, err := s.store.AcceptTeamInvite(r.Context(), token, form.FullName, form.Username, hash, time.Now())
	switch {
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	case errors.Is(err, store.ErrNameTaken):
		writeError(w, http.StatusConflict, problem.FormInvalid)
		return
	case err != nil:
		internalError(w, r, err)
		return
	}
	s.audit(r, "team.invite.accept", member.Email, member.Role)
	s.startMemberSession(w, r, http.StatusCreated, member)
}

func (s *server) updateTeamMemberHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Role string `json:"role"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	role := strings.ToLower(strings.TrimSpace(in.Role))
	if role != "admin" && role != "member" {
		fieldError(w, "role", problem.FormInvalid)
		return
	}
	id := pathID(r)
	err := s.store.UpdateTeamMemberRole(r.Context(), id, role)
	if err == nil {
		s.audit(r, "team.member.update", strconv.FormatInt(id, 10), role)
	}
	s.done(w, r, err)
}

func (s *server) deleteTeamMemberHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteTeamMember(r.Context(), id)
	if err == nil {
		s.audit(r, "team.member.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}
