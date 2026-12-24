package server

import (
	"context"
	"net/http"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/cloudflare"
	surnmail "surn/internal/mail"
	"surn/internal/problem"
	"surn/internal/store"
)

type cloudflareHooks struct {
	VerifyToken func(ctx context.Context, token string) error
	SyncMailDNS func(ctx context.Context, token, domain string, records []surnmail.DNSRecord) (cloudflare.SyncResult, error)
}

func (s *server) cloudflareIntegrationsHandler(w http.ResponseWriter, r *http.Request) {
	items, err := s.store.CloudflareIntegrations(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.reply(w, r, http.StatusOK, items, nil)
}

func (s *server) createCloudflareIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  string `json:"name"`
		Token string `json:"token"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	name := strings.TrimSpace(in.Name)
	token := strings.TrimSpace(in.Token)
	fields := map[string]problem.Code{}
	if len(name) < 2 || len(name) > 80 {
		fields["name"] = problem.FormInvalid
	}
	if len(token) < 10 {
		fields["token"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	verifyFn := s.cfHooks.VerifyToken
	if verifyFn == nil {
		verifyFn = func(ctx context.Context, tok string) error {
			return cloudflare.VerifyToken(ctx, nil, "", tok)
		}
	}
	if err := verifyFn(ctx, token); err != nil {
		fieldError(w, "token", problem.FormInvalid)
		return
	}

	sealed, err := auth.Seal(s.dataDir, "cloudflare:token", []byte(token))
	if err != nil {
		internalError(w, r, err)
		return
	}
	created, err := s.store.CreateCloudflareIntegration(ctx, name, sealed, time.Now())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "cloudflare.create", created.Name, "")
	s.reply(w, r, http.StatusCreated, created, nil)
}

func (s *server) testCloudflareIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	ctx := r.Context()
	item, err := s.store.CloudflareIntegration(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	raw, err := auth.Unseal(s.dataDir, "cloudflare:token", item.TokenSealed)
	if err != nil {
		internalError(w, r, err)
		return
	}
	verifyFn := s.cfHooks.VerifyToken
	if verifyFn == nil {
		verifyFn = func(ctx context.Context, tok string) error {
			return cloudflare.VerifyToken(ctx, nil, "", tok)
		}
	}
	if err := verifyFn(ctx, string(raw)); err != nil {
		s.reply(w, r, http.StatusOK, map[string]any{"ok": false, "error": err.Error()}, nil)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]any{"ok": true}, nil)
}

func (s *server) deleteCloudflareIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteCloudflareIntegration(r.Context(), id)
	if err == nil {
		s.audit(r, "cloudflare.delete", r.PathValue("id"), "")
	}
	s.done(w, r, err)
}

func (s *server) syncMailDomainCloudflareHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	ctx := r.Context()
	dom, err := s.store.MailDomain(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	items, err := s.store.CloudflareIntegrations(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if len(items) == 0 {
		s.done(w, r, store.ErrNotFound)
		return
	}
	raw, err := auth.Unseal(s.dataDir, "cloudflare:token", items[0].TokenSealed)
	if err != nil {
		internalError(w, r, err)
		return
	}

	svc, _ := s.store.MailService(ctx)
	host := svc.Hostname
	if host == "" {
		host = "mail." + dom.Domain
	}
	serverIP := s.resolveMailServerIP(ctx)
	expected := surnmail.ExpectedRecords(dom.Domain, host, dom.DKIMSelector, dom.DKIMPublicKey, serverIP)

	syncFn := s.cfHooks.SyncMailDNS
	if syncFn == nil {
		syncFn = func(ctx context.Context, tok, d string, recs []surnmail.DNSRecord) (cloudflare.SyncResult, error) {
			return cloudflare.SyncMailDNS(ctx, nil, "", tok, d, recs)
		}
	}
	syncRes, err := syncFn(ctx, string(raw), dom.Domain, expected)
	if err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"error":   problem.FormInvalid,
			"message": err.Error(),
		})
		return
	}

	var recs []surnmail.DNSRecord
	var ok bool
	if s.mailHooks.VerifyDNS != nil {
		recs, ok = s.mailHooks.VerifyDNS(ctx, dom.Domain, host, dom.DKIMSelector, dom.DKIMPublicKey, serverIP)
	} else {
		recs, ok = surnmail.VerifyDomainDNS(ctx, nil, dom.Domain, host, dom.DKIMSelector, dom.DKIMPublicKey, serverIP)
	}
	_ = s.store.SetMailDomainVerified(ctx, id, ok)

	s.audit(r, "mail.domain.cloudflare", dom.Domain, syncRes.ZoneID)
	s.reply(w, r, http.StatusOK, map[string]any{
		"zoneId":   syncRes.ZoneID,
		"created":  syncRes.Created,
		"updated":  syncRes.Updated,
		"verified": ok,
		"records":  recs,
	}, nil)
}
