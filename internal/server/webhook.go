package server

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"
	"time"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

const maxWebhookBody = 1 << 20 // 1 MiB

type webhookView struct {
	AppID           int64  `json:"appId"`
	Enabled         bool   `json:"enabled"`
	Token           string `json:"token"`
	Path            string `json:"path"`
	Branch          string `json:"branch"`
	LastTriggeredAt int64  `json:"lastTriggeredAt"`
	LastStatus      string `json:"lastStatus"`
	LastEvent       string `json:"lastEvent"`
	Secret          string `json:"secret,omitempty"`
}

func toWebhookView(w store.AppWebhook, secret string) webhookView {
	return webhookView{
		AppID:           w.AppID,
		Enabled:         w.Enabled,
		Token:           w.Token,
		Path:            "/api/webhooks/deploy/" + w.Token,
		Branch:          w.Branch,
		LastTriggeredAt: w.LastTriggeredAt,
		LastStatus:      w.LastStatus,
		LastEvent:       w.LastEvent,
		Secret:          secret,
	}
}

func (s *server) webhook(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.deploys.Webhook(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.reply(w, r, http.StatusOK, toWebhookView(cfg, ""), nil)
}

func (s *server) updateWebhook(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Enabled bool   `json:"enabled"`
		Branch  string `json:"branch"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	branch := strings.TrimSpace(in.Branch)
	if branch != "" && branch != "*" && !project.ValidBranch(branch) {
		fieldError(w, "branch", problem.BranchInvalid)
		return
	}
	cfg, err := s.deploys.UpdateWebhook(r.Context(), pathID(r), in.Enabled, branch)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.audit(r, "webhook.update", r.PathValue("id"), branch)
	s.reply(w, r, http.StatusOK, toWebhookView(cfg, ""), nil)
}

func (s *server) webhookSecret(w http.ResponseWriter, r *http.Request) {
	secret, err := s.deploys.WebhookSecret(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"secret": secret}, nil)
}

func (s *server) rotateWebhook(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token  bool `json:"token"`
		Secret bool `json:"secret"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if !in.Token && !in.Secret {
		in.Secret = true
	}
	cfg, secret, err := s.deploys.RotateWebhook(r.Context(), pathID(r), in.Token, in.Secret)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.audit(r, "webhook.rotate", r.PathValue("id"), "")
	s.reply(w, r, http.StatusOK, toWebhookView(cfg, secret), nil)
}

func (s *server) triggerWebhook(w http.ResponseWriter, r *http.Request) {
	key := s.clientKey(r)
	if ok, retry := s.webhooks.Allowed(key); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
		writeJSON(w, http.StatusTooManyRequests, errorBody{Error: problem.TooManyAttempts, Minutes: int(math.Ceil(retry.Minutes()))})
		return
	}

	token := r.PathValue("token")
	cfg, err := s.store.WebhookByToken(r.Context(), token)
	if errors.Is(err, store.ErrNotFound) {
		s.webhooks.Fail(key)
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}

	conn := http.NewResponseController(w)
	conn.SetReadDeadline(time.Now().Add(s.bodyTimeout))
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxWebhookBody))
	conn.SetReadDeadline(time.Time{})
	if err != nil {
		writeError(w, http.StatusBadRequest, problem.RequestUnreadable)
		return
	}

	secret, err := s.deploys.UnsealWebhookSecret(cfg)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if !verifyWebhookRequest(r, body, secret) {
		s.webhooks.Fail(key)
		_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "invalid_signature", "")
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "invalid_signature"})
		return
	}
	s.webhooks.Reset(key)

	if !cfg.Enabled {
		writeJSON(w, http.StatusForbidden, map[string]any{"ok": false, "error": "webhook_disabled"})
		return
	}

	event := webhookEventName(r)
	if event == "ping" {
		_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "ping", "ping")
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ping"})
		return
	}
	if !isPushEvent(event) {
		_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "ignored_event", event)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ignored"})
		return
	}

	pushedBranch, deleted, isTag := parseWebhookPush(body)
	if deleted || isTag {
		_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "ignored_event", event)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ignored"})
		return
	}

	app, err := s.store.App(r.Context(), cfg.AppID)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	targetBranch := cfg.Branch
	if targetBranch == "" {
		targetBranch = app.Branch
	}
	if targetBranch != "" && targetBranch != "*" && pushedBranch != "" && pushedBranch != targetBranch {
		_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "ignored_branch", pushedBranch)
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": "ignored"})
		return
	}

	dep, err := s.deploys.Deploy(r.Context(), cfg.AppID)
	if err != nil {
		internalError(w, r, err)
		return
	}
	detail := event
	if pushedBranch != "" {
		detail = "push:" + pushedBranch
	}
	_ = s.store.RecordWebhookTrigger(r.Context(), cfg.AppID, "triggered", detail)
	s.audit(r, "webhook.trigger", strconv.FormatInt(cfg.AppID, 10), detail)
	writeJSON(w, http.StatusAccepted, map[string]any{"ok": true, "status": "queued", "deploymentId": dep.ID})
}

func verifyWebhookRequest(r *http.Request, body []byte, secret string) bool {
	if secret == "" {
		return false
	}
	if sig := r.Header.Get("X-Hub-Signature-256"); sig != "" {
		return verifyHMACSHA256(body, secret, strings.TrimPrefix(sig, "sha256="))
	}
	if sig := r.Header.Get("X-Gitea-Signature"); sig != "" {
		return verifyHMACSHA256(body, secret, sig)
	}
	if sig := r.Header.Get("X-Webhook-Signature"); sig != "" {
		return verifyHMACSHA256(body, secret, strings.TrimPrefix(sig, "sha256="))
	}
	if tok := r.Header.Get("X-Gitlab-Token"); tok != "" {
		return subtle.ConstantTimeCompare([]byte(tok), []byte(secret)) == 1
	}
	if tok := r.Header.Get("X-Webhook-Secret"); tok != "" {
		return subtle.ConstantTimeCompare([]byte(tok), []byte(secret)) == 1
	}
	if authz := r.Header.Get("Authorization"); strings.HasPrefix(authz, "Bearer ") {
		tok := strings.TrimPrefix(authz, "Bearer ")
		return subtle.ConstantTimeCompare([]byte(tok), []byte(secret)) == 1
	}
	return false
}

func verifyHMACSHA256(body []byte, secret, hexSig string) bool {
	got, err := hex.DecodeString(strings.TrimSpace(hexSig))
	if err != nil || len(got) != sha256.Size {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hmac.Equal(got, mac.Sum(nil))
}

func webhookEventName(r *http.Request) string {
	for _, h := range []string{"X-GitHub-Event", "X-Gitea-Event", "X-Gitlab-Event", "X-Event-Key"} {
		if v := strings.TrimSpace(r.Header.Get(h)); v != "" {
			return v
		}
	}
	return "push"
}

func isPushEvent(event string) bool {
	switch strings.ToLower(event) {
	case "push", "push hook", "repo:push":
		return true
	}
	return false
}

func parseWebhookPush(body []byte) (branch string, deleted, isTag bool) {
	if len(bytes.TrimSpace(body)) == 0 {
		return "", false, false
	}
	var payload struct {
		Ref     string `json:"ref"`
		Branch  string `json:"branch"`
		Deleted bool   `json:"deleted"`
		After   string `json:"after"`
		Push    struct {
			Changes []struct {
				New struct {
					Type string `json:"type"`
					Name string `json:"name"`
				} `json:"new"`
			} `json:"changes"`
		} `json:"push"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return "", false, false
	}
	if payload.Deleted || payload.After == "0000000000000000000000000000000000000000" {
		return "", true, false
	}
	if strings.HasPrefix(payload.Ref, "refs/tags/") {
		return "", false, true
	}
	if strings.HasPrefix(payload.Ref, "refs/heads/") {
		return strings.TrimPrefix(payload.Ref, "refs/heads/"), false, false
	}
	if len(payload.Push.Changes) > 0 && payload.Push.Changes[0].New.Type == "branch" {
		return payload.Push.Changes[0].New.Name, false, false
	}
	return payload.Branch, false, false
}
