package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"surn/internal/auth"
	surnmail "surn/internal/mail"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type mailHooks struct {
	Start       func(ctx context.Context, prefix, hostname, adminPass string, roundcube bool) error
	Stop        func(ctx context.Context, prefix string, purge bool) error
	VerifyDNS   func(ctx context.Context, domain, mailHost, selector, pubKey, serverIP string) ([]surnmail.DNSRecord, bool)
	SyncAccount func(ctx context.Context, adminPass, email, fullName, password string, quotaMB int) error
	SyncDomain  func(ctx context.Context, adminPass, domain string) error
	SyncDKIM    func(ctx context.Context, adminPass, domain, selector string, privateKey []byte) error
	DelDKIM     func(ctx context.Context, adminPass, domain string) error
	DelAccount  func(ctx context.Context, adminPass, email string) error
	DelDomain   func(ctx context.Context, adminPass, domain string) error
	Port25Check func(ctx context.Context) bool
}

func (s *server) syncMailDKIM(ctx context.Context, pass string, d store.MailDomain) error {
	privateKey, err := auth.Unseal(s.dataDir, "mail:dkim", d.DKIMPrivateSealed)
	if err != nil {
		return err
	}
	if s.mailHooks.SyncDKIM != nil {
		return s.mailHooks.SyncDKIM(ctx, pass, d.Domain, d.DKIMSelector, privateKey)
	}
	return surnmail.SyncDKIM(ctx, nil, pass, d.Domain, d.DKIMSelector, privateKey)
}

func (s *server) mailAdminPassword(svc store.MailService) (string, error) {
	if !svc.Enabled {
		return "", nil
	}
	if len(svc.AdminPassSealed) == 0 {
		return "", errors.New("mail admin password missing")
	}
	raw, err := auth.Unseal(s.dataDir, "mail:admin", svc.AdminPassSealed)
	return string(raw), err
}

var localPartPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._+-]{0,63}$`)

func (s *server) mailPrefix(ctx context.Context) string {
	id, err := s.store.InstanceID(ctx)
	if err != nil || id == "" {
		return "surn"
	}
	return "surn-" + id
}

func (s *server) mailStatusHandler(w http.ResponseWriter, r *http.Request) {
	svc, err := s.store.MailService(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]bool{"enabled": svc.Enabled}, nil)
}

func (s *server) mailOverviewHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	svc, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	domains, err := s.store.MailDomains(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	mailboxes, err := s.store.MailMailboxes(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	available, err := s.store.KnownAppDomains(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}

	serverIP := ""
	if svc.Enabled || len(domains) > 0 {
		serverIP = s.resolveMailServerIP(ctx)
	}
	type domainView struct {
		store.MailDomain
		Records []surnmail.DNSRecord `json:"records"`
	}
	views := make([]domainView, 0, len(domains))
	for _, d := range domains {
		host := svc.Hostname
		if host == "" {
			host = "mail." + d.Domain
		}
		views = append(views, domainView{
			MailDomain: d,
			Records:    surnmail.ExpectedRecords(d.Domain, host, d.DKIMSelector, d.DKIMPublicKey, serverIP),
		})
	}

	port25 := false
	if svc.Enabled && r.URL.Query().Get("checkPort25") == "1" {
		if s.mailHooks.Port25Check != nil {
			port25 = s.mailHooks.Port25Check(ctx)
		} else {
			port25 = surnmail.CheckPort25(ctx)
		}
	}

	cfs, _ := s.store.CloudflareIntegrations(ctx)

	s.reply(w, r, http.StatusOK, map[string]any{
		"service":              svc,
		"disk":                 surnmail.DiskStats(s.dataDir),
		"serverIp":             serverIP,
		"availableDomains":     available,
		"domains":              views,
		"mailboxes":            mailboxes,
		"port25Open":           port25,
		"cloudflareConfigured": len(cfs) > 0,
	}, nil)
}

func (s *server) enableMailHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Hostname         string `json:"hostname"`
		RoundcubeEnabled bool   `json:"roundcubeEnabled"`
		RoundcubeDomain  string `json:"roundcubeDomain"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	cur, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	hostname := strings.ToLower(strings.TrimSpace(in.Hostname))
	if hostname == "" {
		hostname = cur.Hostname
	}
	if hostname == "" {
		hostname = "mail.localhost"
	} else if !project.ValidDomain(hostname) {
		fieldError(w, "hostname", problem.DomainInvalid)
		return
	}
	rcDomain := strings.ToLower(strings.TrimSpace(in.RoundcubeDomain))
	if in.RoundcubeEnabled && rcDomain != "" && !project.ValidDomain(rcDomain) {
		fieldError(w, "roundcubeDomain", problem.DomainInvalid)
		return
	}

	var adminPass string
	if len(cur.AdminPassSealed) > 0 {
		raw, uerr := auth.Unseal(s.dataDir, "mail:admin", cur.AdminPassSealed)
		if uerr == nil {
			adminPass = string(raw)
		}
	}
	var sealed []byte
	if adminPass == "" {
		buf := make([]byte, 16)
		_, _ = rand.Read(buf)
		adminPass = hex.EncodeToString(buf)
		sealed, err = auth.Seal(s.dataDir, "mail:admin", []byte(adminPass))
		if err != nil {
			internalError(w, r, err)
			return
		}
	} else {
		sealed = cur.AdminPassSealed
	}

	startFn := s.mailHooks.Start
	if startFn == nil {
		startFn = surnmail.StartContainers
	}
	if err := startFn(ctx, s.mailPrefix(ctx), hostname, adminPass, in.RoundcubeEnabled); err != nil {
		log.Printf("mail start failed for %s (roundcube=%t): %v", hostname, in.RoundcubeEnabled, err)
		writeError(w, http.StatusBadGateway, problem.MailStartFailed)
		return
	}
	domains, err := s.store.MailDomains(ctx)
	if err != nil {
		log.Printf("mail configuration read failed after start: %v", err)
		writeError(w, http.StatusBadGateway, problem.MailConfigFailed)
		return
	}
	for _, d := range domains {
		syncDomain := s.mailHooks.SyncDomain
		if syncDomain == nil {
			syncDomain = func(ctx context.Context, pass, domain string) error {
				return surnmail.SyncDomain(ctx, nil, pass, domain)
			}
		}
		if err := syncDomain(ctx, adminPass, d.Domain); err != nil {
			log.Printf("mail domain sync failed for %s: %v", d.Domain, err)
			writeError(w, http.StatusBadGateway, problem.MailConfigFailed)
			return
		}
		if err := s.syncMailDKIM(ctx, adminPass, d); err != nil {
			log.Printf("mail DKIM sync failed for %s: %v", d.Domain, err)
			writeError(w, http.StatusBadGateway, problem.MailConfigFailed)
			return
		}
	}

	saved, err := s.store.SaveMailService(ctx, store.MailService{
		Enabled:          true,
		Hostname:         hostname,
		AdminPassSealed:  sealed,
		RoundcubeEnabled: in.RoundcubeEnabled,
		RoundcubeDomain:  rcDomain,
	}, time.Now())
	if err == nil {
		s.audit(r, "mail.service.enable", hostname, "")
	} else {
		log.Printf("mail service state save failed for %s: %v", hostname, err)
	}
	if err != nil {
		writeError(w, http.StatusBadGateway, problem.MailConfigFailed)
		return
	}
	if s.deploys != nil {
		if err := s.deploys.RefreshProxy(ctx); err != nil {
			log.Printf("mail proxy route refresh failed for %s: %v", hostname, err)
			writeError(w, http.StatusBadGateway, problem.MailConfigFailed)
			return
		}
	}
	s.reply(w, r, http.StatusOK, saved, nil)
}

func (s *server) disableMailHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Purge bool `json:"purge"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()

	stopFn := s.mailHooks.Stop
	if stopFn == nil {
		stopFn = surnmail.StopAndClean
	}
	if err := stopFn(ctx, s.mailPrefix(ctx), in.Purge); err != nil {
		internalError(w, r, err)
		return
	}
	if in.Purge {
		if err := s.store.ClearMailData(ctx); err != nil {
			internalError(w, r, err)
			return
		}
		if s.deploys != nil {
			if err := s.deploys.RefreshProxy(ctx); err != nil {
				internalError(w, r, err)
				return
			}
		}
		s.audit(r, "mail.service.purge", "all", "")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	cur, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	cur.Enabled = false
	if _, err := s.store.SaveMailService(ctx, cur, time.Now()); err != nil {
		internalError(w, r, err)
		return
	}
	if s.deploys != nil {
		if err := s.deploys.RefreshProxy(ctx); err != nil {
			internalError(w, r, err)
			return
		}
	}
	s.audit(r, "mail.service.disable", cur.Hostname, "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) createMailDomainHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Domain string `json:"domain"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	domain := strings.ToLower(strings.TrimSpace(in.Domain))
	if !project.ValidDomain(domain) {
		fieldError(w, "domain", problem.DomainInvalid)
		return
	}
	pub, priv, err := surnmail.GenerateDKIM()
	if err != nil {
		internalError(w, r, err)
		return
	}
	privSealed, err := auth.Seal(s.dataDir, "mail:dkim", priv)
	if err != nil {
		internalError(w, r, err)
		return
	}
	created, err := s.store.CreateMailDomain(r.Context(), domain, "surn", pub, privSealed, time.Now())
	if errors.Is(err, store.ErrDomainTaken) {
		fieldError(w, "domain", problem.DomainTaken)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	created.DKIMPrivateSealed = privSealed
	if svc, serr := s.store.MailService(r.Context()); serr == nil && svc.Enabled {
		if pass, uerr := s.mailAdminPassword(svc); uerr == nil {
			syncDom := s.mailHooks.SyncDomain
			if syncDom == nil {
				syncDom = func(ctx context.Context, adminPass, dom string) error {
					return surnmail.SyncDomain(ctx, nil, adminPass, dom)
				}
			}
			if err := syncDom(r.Context(), pass, domain); err != nil {
				_ = s.store.DeleteMailDomain(r.Context(), created.ID)
				writeError(w, http.StatusBadGateway, problem.Internal)
				return
			}
			if err := s.syncMailDKIM(r.Context(), pass, created); err != nil {
				_ = s.store.DeleteMailDomain(r.Context(), created.ID)
				writeError(w, http.StatusBadGateway, problem.Internal)
				return
			}
		} else {
			_ = s.store.DeleteMailDomain(r.Context(), created.ID)
			internalError(w, r, uerr)
			return
		}
	} else if serr != nil {
		_ = s.store.DeleteMailDomain(r.Context(), created.ID)
		internalError(w, r, serr)
		return
	}
	s.audit(r, "mail.domain.create", domain, "")
	s.reply(w, r, http.StatusCreated, created, nil)
}

func (s *server) resolveMailServerIP(ctx context.Context) string {
	if gen, err := s.store.GeneralSettings(ctx); err == nil && gen.PublicIPv4 != "" {
		return gen.PublicIPv4
	}
	detect := s.ipDetector
	if detect == nil {
		detect = defaultDetectPublicIPs
	}
	ip4, _ := detect(ctx)
	return ip4
}

func (s *server) verifyMailDomainHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	ctx := r.Context()
	d, err := s.store.MailDomain(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	svc, _ := s.store.MailService(ctx)
	host := svc.Hostname
	if host == "" {
		host = "mail." + d.Domain
	}
	serverIP := s.resolveMailServerIP(ctx)

	var recs []surnmail.DNSRecord
	var ok bool
	if s.mailHooks.VerifyDNS != nil {
		recs, ok = s.mailHooks.VerifyDNS(ctx, d.Domain, host, d.DKIMSelector, d.DKIMPublicKey, serverIP)
	} else {
		recs, ok = surnmail.VerifyDomainDNS(ctx, nil, d.Domain, host, d.DKIMSelector, d.DKIMPublicKey, serverIP)
	}
	if err := s.store.SetMailDomainVerified(ctx, id, ok); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "mail.domain.verify", d.Domain, strconv.FormatBool(ok))
	s.reply(w, r, http.StatusOK, map[string]any{
		"verified": ok,
		"records":  recs,
	}, nil)
}

func (s *server) deleteMailDomainHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	var in struct {
		Domain   string `json:"domain"`
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	dom, err := s.store.MailDomain(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if !strings.EqualFold(strings.TrimSpace(in.Domain), dom.Domain) {
		fieldError(w, "domain", problem.FormInvalid)
		return
	}
	if !s.confirmPassword(w, r, in.Password) {
		return
	}
	boxes, err := s.store.MailMailboxes(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	for _, box := range boxes {
		if box.DomainID == id {
			fieldError(w, "domain", problem.FormInvalid)
			return
		}
	}
	svc, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if svc.Enabled {
		pass, err := s.mailAdminPassword(svc)
		if err != nil {
			internalError(w, r, err)
			return
		}
		del := s.mailHooks.DelDomain
		if del == nil {
			del = func(ctx context.Context, pass, domain string) error {
				return surnmail.DeleteAccount(ctx, nil, pass, domain)
			}
		}
		if err := del(ctx, pass, dom.Domain); err != nil {
			writeError(w, http.StatusBadGateway, problem.Internal)
			return
		}
		delDKIM := s.mailHooks.DelDKIM
		if delDKIM == nil {
			delDKIM = func(ctx context.Context, pass, domain string) error {
				return surnmail.DeleteDKIM(ctx, nil, pass, domain)
			}
		}
		if err := delDKIM(ctx, pass, dom.Domain); err != nil {
			writeError(w, http.StatusBadGateway, problem.Internal)
			return
		}
	}
	if err := s.store.DeleteMailDomain(ctx, id); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "mail.domain.delete", dom.Domain, "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) createMailMailboxHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		DomainID  int64  `json:"domainId"`
		LocalPart string `json:"localPart"`
		FullName  string `json:"fullName"`
		Password  string `json:"password"`
		QuotaMB   int    `json:"quotaMb"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	fields := map[string]problem.Code{}
	local := strings.ToLower(strings.TrimSpace(in.LocalPart))
	if !localPartPattern.MatchString(local) {
		fields["localPart"] = problem.FormInvalid
	}
	fullName := strings.TrimSpace(in.FullName)
	if len(fullName) < 2 || len(fullName) > 120 {
		fields["fullName"] = problem.FormInvalid
	}
	if !isStrongMailboxPassword(in.Password) {
		fields["password"] = problem.PasswordWeak
	}
	if in.QuotaMB < 0 {
		fields["quotaMb"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	dom, err := s.store.MailDomain(ctx, in.DomainID)
	if errors.Is(err, store.ErrNotFound) {
		fieldError(w, "domainId", problem.NotFound)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}

	mb, err := s.store.CreateMailMailbox(ctx, dom.ID, dom.Domain, local, fullName, in.QuotaMB, time.Now())
	if errors.Is(err, store.ErrNameTaken) {
		fieldError(w, "localPart", problem.NameTaken)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	svc, err := s.store.MailService(ctx)
	if err != nil {
		_ = s.store.DeleteMailMailbox(ctx, mb.ID)
		internalError(w, r, err)
		return
	}
	if svc.Enabled {
		if pass, uerr := s.mailAdminPassword(svc); uerr == nil {
			syncFn := s.mailHooks.SyncAccount
			if syncFn == nil {
				syncFn = func(ctx context.Context, adminPass, email, fn, pw string, q int) error {
					return surnmail.SyncAccount(ctx, nil, adminPass, email, fn, pw, q)
				}
			}
			if err := syncFn(ctx, pass, local+"@"+dom.Domain, fullName, in.Password, in.QuotaMB); err != nil {
				_ = s.store.DeleteMailMailbox(ctx, mb.ID)
				writeError(w, http.StatusBadGateway, problem.Internal)
				return
			}
		} else {
			_ = s.store.DeleteMailMailbox(ctx, mb.ID)
			internalError(w, r, uerr)
			return
		}
	}

	s.audit(r, "mail.mailbox.create", mb.Email, strconv.Itoa(in.QuotaMB)+"MB")
	s.reply(w, r, http.StatusCreated, mb, nil)
}

func (s *server) updateMailMailboxHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	var in struct {
		FullName string `json:"fullName"`
		Password string `json:"password"`
		QuotaMB  int    `json:"quotaMb"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	fields := map[string]problem.Code{}
	fullName := strings.TrimSpace(in.FullName)
	if len(fullName) < 2 || len(fullName) > 120 {
		fields["fullName"] = problem.FormInvalid
	}
	if in.Password != "" && !isStrongMailboxPassword(in.Password) {
		fields["password"] = problem.PasswordWeak
	}
	if in.QuotaMB < 0 {
		fields["quotaMb"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	old, err := s.store.MailMailbox(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	svc, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if svc.Enabled {
		if pass, uerr := s.mailAdminPassword(svc); uerr == nil {
			if s.mailHooks.SyncAccount != nil {
				err = s.mailHooks.SyncAccount(ctx, pass, old.Email, fullName, in.Password, in.QuotaMB)
			} else {
				err = surnmail.UpdateAccount(ctx, nil, pass, old.Email, fullName, in.Password, in.QuotaMB)
			}
			if err != nil {
				writeError(w, http.StatusBadGateway, problem.Internal)
				return
			}
		} else {
			internalError(w, r, uerr)
			return
		}
	}
	mb, err := s.store.UpdateMailMailbox(ctx, id, fullName, in.QuotaMB)
	if err != nil {
		s.done(w, r, err)
		return
	}

	s.audit(r, "mail.mailbox.update", mb.Email, strconv.Itoa(mb.QuotaMB)+"MB")
	s.reply(w, r, http.StatusOK, mb, nil)
}

func (s *server) syncMailHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	svc, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	domains, err := s.store.MailDomains(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	mailboxes, err := s.store.MailMailboxes(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}

	if svc.Enabled {
		if pass, uerr := s.mailAdminPassword(svc); uerr == nil {
			adminPass := pass
			syncDom := s.mailHooks.SyncDomain
			if syncDom == nil {
				syncDom = func(ctx context.Context, pass, dom string) error {
					return surnmail.SyncDomain(ctx, nil, pass, dom)
				}
			}
			for _, d := range domains {
				if err := syncDom(ctx, adminPass, d.Domain); err != nil {
					writeError(w, http.StatusBadGateway, problem.Internal)
					return
				}
				if err := s.syncMailDKIM(ctx, adminPass, d); err != nil {
					writeError(w, http.StatusBadGateway, problem.Internal)
					return
				}
			}
			for _, mb := range mailboxes {
				if s.mailHooks.SyncAccount != nil {
					err = s.mailHooks.SyncAccount(ctx, adminPass, mb.Email, mb.FullName, "", mb.QuotaMB)
				} else {
					err = surnmail.UpdateAccount(ctx, nil, adminPass, mb.Email, mb.FullName, "", mb.QuotaMB)
				}
				if err != nil {
					writeError(w, http.StatusBadGateway, problem.Internal)
					return
				}
			}
		} else {
			internalError(w, r, uerr)
			return
		}
	}

	s.audit(r, "mail.sync", strconv.Itoa(len(domains))+"d", strconv.Itoa(len(mailboxes))+"m")
	s.reply(w, r, http.StatusOK, map[string]int{
		"domains":   len(domains),
		"mailboxes": len(mailboxes),
	}, nil)
}

func isStrongMailboxPassword(pw string) bool {
	if len(pw) < 8 || len(pw) > 128 {
		return false
	}
	var hasUpper, hasLower, hasDigit bool
	for _, r := range pw {
		switch {
		case unicode.IsUpper(r):
			hasUpper = true
		case unicode.IsLower(r):
			hasLower = true
		case unicode.IsDigit(r):
			hasDigit = true
		}
	}
	return hasUpper && hasLower && hasDigit
}

func (s *server) deleteMailMailboxHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	var in struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	mb, err := s.store.MailMailbox(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if !strings.EqualFold(strings.TrimSpace(in.Email), mb.Email) {
		fieldError(w, "email", problem.FormInvalid)
		return
	}
	if !s.confirmPassword(w, r, in.Password) {
		return
	}
	svc, err := s.store.MailService(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if svc.Enabled {
		if pass, uerr := s.mailAdminPassword(svc); uerr == nil {
			delFn := s.mailHooks.DelAccount
			if delFn == nil {
				delFn = func(ctx context.Context, adminPass, email string) error {
					return surnmail.DeleteAccount(ctx, nil, adminPass, email)
				}
			}
			if err := delFn(ctx, pass, mb.Email); err != nil {
				writeError(w, http.StatusBadGateway, problem.Internal)
				return
			}
		} else {
			internalError(w, r, uerr)
			return
		}
	}
	if err := s.store.DeleteMailMailbox(ctx, id); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "mail.mailbox.delete", mb.Email, "")
	w.WriteHeader(http.StatusNoContent)
}
