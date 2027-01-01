package server

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/mail"
	"net/netip"
	"os"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/notify"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type smtpServerView struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Host        string `json:"host"`
	Port        int    `json:"port"`
	Encryption  string `json:"encryption"`
	Username    string `json:"username"`
	HasPassword bool   `json:"hasPassword"`
	TimeoutSec  int    `json:"timeoutSec"`
	EHLODomain  string `json:"ehloDomain"`
	UpdatedAt   int64  `json:"updatedAt"`
}

type emailSettingsView struct {
	DeliveryMode     string           `json:"deliveryMode"`
	FromName         string           `json:"fromName"`
	FromAddress      string           `json:"fromAddress"`
	NotifFromName    string           `json:"notifFromName"`
	NotifFromAddress string           `json:"notifFromAddress"`
	HasResendKey     bool             `json:"hasResendKey"`
	ActiveSMTPID     int64            `json:"activeSmtpId"`
	Servers          []smtpServerView `json:"servers"`
	UpdatedAt        int64            `json:"updatedAt"`
}

func (s *server) buildEmailView(ctx context.Context) (emailSettingsView, error) {
	cfg, err := s.store.EmailSettings(ctx)
	if err != nil {
		return emailSettingsView{}, err
	}
	servers, err := s.store.SMTPServers(ctx)
	if err != nil {
		return emailSettingsView{}, err
	}
	list := make([]smtpServerView, 0, len(servers))
	for _, srv := range servers {
		list = append(list, smtpServerView{
			ID:          srv.ID,
			Name:        srv.Name,
			Host:        srv.Host,
			Port:        srv.Port,
			Encryption:  srv.Encryption,
			Username:    srv.Username,
			HasPassword: len(srv.SealedPassword) > 0,
			TimeoutSec:  srv.TimeoutSec,
			EHLODomain:  srv.EHLODomain,
			UpdatedAt:   srv.UpdatedAt,
		})
	}
	return emailSettingsView{
		DeliveryMode:     cfg.DeliveryMode,
		FromName:         cfg.FromName,
		FromAddress:      cfg.FromAddress,
		NotifFromName:    cfg.NotifFromName,
		NotifFromAddress: cfg.NotifFromAddress,
		HasResendKey:     len(cfg.SealedResendKey) > 0,
		ActiveSMTPID:     cfg.ActiveSMTPID,
		Servers:          list,
		UpdatedAt:        cfg.UpdatedAt,
	}, nil
}

func (s *server) emailSettingsHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	view, err := s.buildEmailView(r.Context())
	s.reply(w, r, http.StatusOK, view, err)
}

func validEmailAddress(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", false
	}
	addr, err := mail.ParseAddress(raw)
	if err != nil || addr.Address != raw || !strings.Contains(raw, "@") {
		return "", false
	}
	return addr.Address, true
}

func validHostOrIP(raw string) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return false
	}
	if _, err := netip.ParseAddr(raw); err == nil {
		return true
	}
	return validTargetHost(raw)
}

func (s *server) saveEmailSettingsHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct {
		DeliveryMode     string `json:"deliveryMode"`
		FromName         string `json:"fromName"`
		FromAddress      string `json:"fromAddress"`
		NotifFromName    string `json:"notifFromName"`
		NotifFromAddress string `json:"notifFromAddress"`
		ResendAPIKey     string `json:"resendApiKey"`
		ActiveSMTPID     int64  `json:"activeSmtpId"`
		SMTP             *struct {
			ID         int64  `json:"id"`
			Host       string `json:"host"`
			Port       int    `json:"port"`
			Encryption string `json:"encryption"`
			Username   string `json:"username"`
			Password   string `json:"password"`
			TimeoutSec int    `json:"timeoutSec"`
			EHLODomain string `json:"ehloDomain"`
		} `json:"smtp"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}

	cur, err := s.store.EmailSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}

	fields := map[string]problem.Code{}
	if in.DeliveryMode != "none" && in.DeliveryMode != "resend" && in.DeliveryMode != "smtp" {
		fields["deliveryMode"] = problem.FormInvalid
	}

	in.FromName = strings.TrimSpace(in.FromName)
	in.FromAddress = strings.TrimSpace(in.FromAddress)
	in.NotifFromName = strings.TrimSpace(in.NotifFromName)
	in.NotifFromAddress = strings.TrimSpace(in.NotifFromAddress)
	in.ResendAPIKey = strings.TrimSpace(in.ResendAPIKey)

	if in.DeliveryMode != "none" {
		if in.FromName == "" {
			fields["fromName"] = problem.NameMissing
		}
		if addr, ok := validEmailAddress(in.FromAddress); !ok {
			fields["fromAddress"] = problem.EmailInvalid
		} else {
			in.FromAddress = addr
		}
	} else if in.FromAddress != "" {
		if addr, ok := validEmailAddress(in.FromAddress); !ok {
			fields["fromAddress"] = problem.EmailInvalid
		} else {
			in.FromAddress = addr
		}
	}

	if in.NotifFromAddress != "" {
		if addr, ok := validEmailAddress(in.NotifFromAddress); !ok {
			fields["notifFromAddress"] = problem.EmailInvalid
		} else {
			in.NotifFromAddress = addr
		}
	}

	if in.DeliveryMode == "resend" && in.ResendAPIKey == "" && len(cur.SealedResendKey) == 0 {
		fields["resendApiKey"] = problem.APIKeyMissing
	}

	var curSMTP store.SMTPServer
	if in.SMTP != nil {
		targetID := in.SMTP.ID
		if targetID <= 0 {
			targetID = cur.ActiveSMTPID
		}
		curSMTP, err = s.store.SMTPServer(r.Context(), targetID)
		if errors.Is(err, store.ErrNotFound) {
			fields["activeSmtpId"] = problem.NotFound
		} else if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		} else {
			in.SMTP.Host = strings.TrimSpace(in.SMTP.Host)
			in.SMTP.Username = strings.TrimSpace(in.SMTP.Username)
			in.SMTP.EHLODomain = strings.TrimSpace(in.SMTP.EHLODomain)
			if in.DeliveryMode == "smtp" && !validHostOrIP(in.SMTP.Host) {
				fields["host"] = problem.HostInvalid
			} else if in.SMTP.Host != "" && !validHostOrIP(in.SMTP.Host) {
				fields["host"] = problem.HostInvalid
			}
			if in.SMTP.Port < 1 || in.SMTP.Port > 65535 {
				fields["port"] = problem.PortInvalid
			}
			if in.SMTP.Encryption != "starttls" && in.SMTP.Encryption != "tls" && in.SMTP.Encryption != "none" {
				fields["encryption"] = problem.FormInvalid
			}
			if in.SMTP.TimeoutSec < 5 || in.SMTP.TimeoutSec > 300 {
				fields["timeoutSec"] = problem.LimitsInvalid
			}
			if in.SMTP.EHLODomain != "" && !validTargetHost(in.SMTP.EHLODomain) {
				fields["ehloDomain"] = problem.DomainInvalid
			}
		}
	}

	activeID := in.ActiveSMTPID
	if activeID <= 0 {
		activeID = cur.ActiveSMTPID
	}
	if activeID > 0 {
		if _, err := s.store.SMTPServer(r.Context(), activeID); errors.Is(err, store.ErrNotFound) {
			fields["activeSmtpId"] = problem.NotFound
		} else if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	now := time.Now()
	sealedResend := cur.SealedResendKey
	if in.ResendAPIKey != "" {
		sealedResend, err = auth.Seal(s.dataDir, "email:resend", []byte(in.ResendAPIKey))
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
	}

	if in.SMTP != nil && curSMTP.ID > 0 {
		sealedPass := curSMTP.SealedPassword
		if in.SMTP.Password != "" {
			sealedPass, err = auth.Seal(s.dataDir, fmt.Sprintf("email:smtp:%d", curSMTP.ID), []byte(in.SMTP.Password))
			if err != nil {
				s.reply(w, r, http.StatusOK, nil, err)
				return
			}
		}
		if _, err := s.store.SaveSMTPServer(r.Context(), store.SMTPServer{
			ID:             curSMTP.ID,
			Name:           curSMTP.Name,
			Host:           in.SMTP.Host,
			Port:           in.SMTP.Port,
			Encryption:     in.SMTP.Encryption,
			Username:       in.SMTP.Username,
			SealedPassword: sealedPass,
			TimeoutSec:     in.SMTP.TimeoutSec,
			EHLODomain:     in.SMTP.EHLODomain,
		}, now); err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
	}

	if in.FromName == "" {
		in.FromName = cur.FromName
	}

	if _, err := s.store.SaveEmailSettings(r.Context(), store.EmailSettings{
		DeliveryMode:     in.DeliveryMode,
		FromName:         in.FromName,
		FromAddress:      in.FromAddress,
		NotifFromName:    in.NotifFromName,
		NotifFromAddress: in.NotifFromAddress,
		SealedResendKey:  sealedResend,
		ActiveSMTPID:     activeID,
	}, now); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}

	s.audit(r, "settings.email.update", in.DeliveryMode, "")
	view, err := s.buildEmailView(r.Context())
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) createSMTPServerHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct{ Name string }
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	srv, err := s.store.CreateSMTPServer(r.Context(), name, time.Now())
	if errors.Is(err, store.ErrNameTaken) {
		fieldError(w, "name", problem.NameTaken)
		return
	}
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	cur, err := s.store.EmailSettings(r.Context())
	if err == nil {
		cur.ActiveSMTPID = srv.ID
		_, err = s.store.SaveEmailSettings(r.Context(), cur, time.Now())
	}
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	view, err := s.buildEmailView(r.Context())
	s.reply(w, r, http.StatusCreated, view, err)
}

func (s *server) renameSMTPServerHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	var in struct{ Name string }
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	err = s.store.RenameSMTPServer(r.Context(), id, name, time.Now())
	if errors.Is(err, store.ErrNameTaken) {
		fieldError(w, "name", problem.NameTaken)
		return
	}
	if err != nil {
		s.done(w, r, err)
		return
	}
	view, err := s.buildEmailView(r.Context())
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) emailSecretHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	kind := r.URL.Query().Get("kind")
	switch kind {
	case "resend":
		cfg, err := s.store.EmailSettings(r.Context())
		if err != nil || len(cfg.SealedResendKey) == 0 {
			writeError(w, http.StatusNotFound, problem.NotFound)
			return
		}
		plain, err := auth.Unseal(s.dataDir, "email:resend", cfg.SealedResendKey)
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		s.reply(w, r, http.StatusOK, map[string]string{"secret": string(plain)}, nil)
	case "smtp":
		id, err := strconv.ParseInt(r.URL.Query().Get("serverId"), 10, 64)
		if err != nil || id <= 0 {
			writeError(w, http.StatusNotFound, problem.NotFound)
			return
		}
		srv, err := s.store.SMTPServer(r.Context(), id)
		if errors.Is(err, store.ErrNotFound) || len(srv.SealedPassword) == 0 {
			writeError(w, http.StatusNotFound, problem.NotFound)
			return
		}
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		plain, err := auth.Unseal(s.dataDir, fmt.Sprintf("email:smtp:%d", srv.ID), srv.SealedPassword)
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		s.reply(w, r, http.StatusOK, map[string]string{"secret": string(plain)}, nil)
	default:
		writeError(w, http.StatusNotFound, problem.NotFound)
	}
}

func (s *server) sendTestEmailHandler(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct{ To string }
	if !s.readJSON(w, r, &in) {
		return
	}
	cfg, err := s.store.EmailSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	if cfg.DeliveryMode == "none" {
		fieldError(w, "deliveryMode", problem.FormInvalid)
		return
	}
	to := strings.TrimSpace(in.To)
	if to == "" {
		admin, err := s.store.Admin(r.Context())
		if err == nil {
			to = admin.Email
		}
	}
	if _, ok := validEmailAddress(to); !ok {
		fieldError(w, "to", problem.EmailInvalid)
		return
	}
	from := &mail.Address{Name: cfg.FromName, Address: cfg.FromAddress}
	panelURL := os.Getenv("SURN_URL")
	instanceName := "Surn"
	if gen, err := s.store.GeneralSettings(r.Context()); err == nil {
		if gen.PanelURL != "" {
			panelURL = gen.PanelURL
		}
		if gen.Name != "" {
			instanceName = gen.Name
		}
	}
	if panelURL == "" && s.trustedOrigin != "" {
		panelURL = s.trustedOrigin
	}

	if cfg.DeliveryMode == "resend" {
		keyBytes, err := auth.Unseal(s.dataDir, "email:resend", cfg.SealedResendKey)
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		subject, textBody, htmlBody := notify.TransactionalTestEmail(panelURL, instanceName, "Resend", from.String(), time.Now())
		if err := s.deliverResendTest(r.Context(), string(keyBytes), from, to, subject, textBody, htmlBody); err != nil {
			writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
			return
		}
	} else {
		srv, err := s.store.SMTPServer(r.Context(), cfg.ActiveSMTPID)
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		providerLabel := fmt.Sprintf("SMTP (%s · %s:%d)", srv.Name, srv.Host, srv.Port)
		subject, textBody, htmlBody := notify.TransactionalTestEmail(panelURL, instanceName, providerLabel, from.String(), time.Now())
		pass := ""
		if len(srv.SealedPassword) > 0 {
			b, err := auth.Unseal(s.dataDir, fmt.Sprintf("email:smtp:%d", srv.ID), srv.SealedPassword)
			if err != nil {
				s.reply(w, r, http.StatusOK, nil, err)
				return
			}
			pass = string(b)
		}
		smtpFn := s.smtpTestSender
		if smtpFn == nil {
			smtpFn = notify.SendSMTP
		}
		if err := smtpFn(r.Context(), srv.Host, srv.Port, srv.Encryption, srv.EHLODomain, srv.TimeoutSec, srv.Username, pass, from, []string{to}, subject, textBody, htmlBody); err != nil {
			writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
			return
		}
	}

	s.audit(r, "settings.email.test", cfg.DeliveryMode, to)
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) deliverResendTest(ctx context.Context, apiKey string, from *mail.Address, to, subject, text, html string) error {
	payload, _ := json.Marshal(map[string]any{
		"from":    from.String(),
		"to":      []string{to},
		"subject": subject,
		"text":    text,
		"html":    html,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://api.resend.com/emails", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+apiKey)
	req.Header.Set("Content-Type", "application/json")
	client := s.oauthClient
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("resend status %d", resp.StatusCode)
	}
	return nil
}
