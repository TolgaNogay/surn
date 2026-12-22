package server

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

const passkeyCookie = "surn_passkey"

type passkeyCeremony struct {
	data                        webauthn.SessionData
	kind, binding, name, origin string
	expires                     time.Time
}
type passkeyUser struct {
	admin       store.Admin
	handle      []byte
	credentials []webauthn.Credential
}

func (u passkeyUser) WebAuthnID() []byte                         { return u.handle }
func (u passkeyUser) WebAuthnName() string                       { return u.admin.Username }
func (u passkeyUser) WebAuthnDisplayName() string                { return u.admin.FullName }
func (u passkeyUser) WebAuthnCredentials() []webauthn.Credential { return u.credentials }

func (s *server) passkeyRP(r *http.Request) (*webauthn.WebAuthn, error) {
	adv, err := s.store.AdvancedSettings(r.Context())
	if err != nil {
		return nil, err
	}
	if adv.Passkeys != "enabled" {
		return nil, errors.New("passkeys disabled")
	}
	settings, err := s.store.GeneralSettings(r.Context())
	if err != nil {
		return nil, err
	}
	origin := settings.PanelURL
	if origin == "" {
		origin = s.trustedOrigin
	}
	if origin == "" {
		scheme := "http"
		if s.isHTTPS(r) {
			scheme = "https"
		}
		origin = scheme + "://" + r.Host
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("invalid passkey origin")
	}
	host := strings.ToLower(u.Hostname())
	if u.Scheme != "https" && !(u.Scheme == "http" && host == "localhost") {
		return nil, errors.New("passkeys need a secure origin")
	}
	config := &webauthn.Config{RPID: host, RPDisplayName: "Surn", RPOrigins: []string{u.Scheme + "://" + u.Host}, AuthenticatorSelection: protocol.AuthenticatorSelection{UserVerification: protocol.VerificationRequired}, AttestationPreference: protocol.PreferNoAttestation}
	config.Timeouts.Login = webauthn.TimeoutConfig{Enforce: true, Timeout: 2 * time.Minute}
	config.Timeouts.Registration = config.Timeouts.Login
	return webauthn.New(config)
}

func (s *server) loadPasskeyUser(r *http.Request) (passkeyUser, []store.Passkey, error) {
	var u passkeyUser
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		return u, nil, err
	}
	u.admin = admin
	u.handle, err = s.store.PasskeyHandle(r.Context())
	if err != nil {
		return u, nil, err
	}
	list, err := s.store.Passkeys(r.Context())
	if err != nil {
		return u, nil, err
	}
	for _, p := range list {
		var c webauthn.Credential
		if err := json.Unmarshal(p.Data, &c); err != nil {
			return u, nil, err
		}
		u.credentials = append(u.credentials, c)
	}
	return u, list, nil
}

func (s *server) savePasskeyCeremony(w http.ResponseWriter, r *http.Request, c passkeyCeremony) bool {
	token := rand.Text()
	c.expires = time.Now().Add(2 * time.Minute)
	s.passkeyMu.Lock()
	defer s.passkeyMu.Unlock()
	if s.passkeySessions == nil {
		s.passkeySessions = map[string]passkeyCeremony{}
	}
	for key, old := range s.passkeySessions {
		if time.Now().After(old.expires) {
			delete(s.passkeySessions, key)
		}
	}
	if len(s.passkeySessions) >= 1000 {
		writeError(w, http.StatusTooManyRequests, problem.TooManyAttempts)
		return false
	}
	s.passkeySessions[string(hashToken(token))] = c
	http.SetCookie(w, &http.Cookie{Name: passkeyCookie, Value: token, Path: "/api/passkeys", HttpOnly: true, Secure: s.isHTTPS(r), SameSite: http.SameSiteStrictMode, MaxAge: 120})
	return true
}
func (s *server) takePasskeyCeremony(w http.ResponseWriter, r *http.Request, kind, binding string, rp *webauthn.WebAuthn) (passkeyCeremony, bool) {
	cookie, err := r.Cookie(passkeyCookie)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "passkey_expired")
		return passkeyCeremony{}, false
	}
	key := string(hashToken(cookie.Value))
	s.passkeyMu.Lock()
	c, ok := s.passkeySessions[key]
	delete(s.passkeySessions, key)
	s.passkeyMu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: passkeyCookie, Value: "", Path: "/api/passkeys", HttpOnly: true, Secure: s.isHTTPS(r), SameSite: http.SameSiteStrictMode, MaxAge: -1})
	if !ok || c.kind != kind || c.binding != binding || time.Now().After(c.expires) || c.origin != rp.Config.RPOrigins[0] {
		writeError(w, http.StatusUnauthorized, "passkey_expired")
		return c, false
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, problem.JSONNeeded)
		return c, false
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBody)
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(s.bodyTimeout))
	return c, true
}
func (s *server) passkeyStatus(w http.ResponseWriter, r *http.Request) {
	_, err := s.passkeyRP(r)
	writeJSON(w, http.StatusOK, map[string]bool{"available": err == nil})
}
func (s *server) passkeys(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	keys, err := s.store.Passkeys(r.Context())
	if err != nil {
		s.done(w, r, err)
		return
	}
	_, rpErr := s.passkeyRP(r)
	writeJSON(w, http.StatusOK, map[string]any{"keys": keys, "available": rpErr == nil})
}
func (s *server) beginPasskeyRegistration(w http.ResponseWriter, r *http.Request) {
	hash, ok := s.session(w, r)
	if !ok {
		return
	}
	var in struct {
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	rp, err := s.passkeyRP(r)
	if err != nil {
		writeError(w, http.StatusConflict, "passkey_unavailable")
		return
	}
	user, keys, err := s.loadPasskeyUser(r)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if len(keys) >= 20 {
		writeError(w, http.StatusConflict, "passkey_limit")
		return
	}
	options, session, err := rp.BeginRegistration(user, webauthn.WithResidentKeyRequirement(protocol.ResidentKeyRequirementRequired), webauthn.WithExclusions(webauthn.Credentials(user.credentials).CredentialDescriptors()))
	if err != nil {
		internalError(w, r, err)
		return
	}
	if s.savePasskeyCeremony(w, r, passkeyCeremony{data: *session, kind: "register", binding: string(hash), name: name, origin: rp.Config.RPOrigins[0]}) {
		writeJSON(w, http.StatusOK, options)
	}
}
func (s *server) finishPasskeyRegistration(w http.ResponseWriter, r *http.Request) {
	hash, ok := s.session(w, r)
	if !ok {
		return
	}
	rp, err := s.passkeyRP(r)
	if err != nil {
		writeError(w, http.StatusConflict, "passkey_unavailable")
		return
	}
	c, ok := s.takePasskeyCeremony(w, r, "register", string(hash), rp)
	if !ok {
		return
	}
	user, _, err := s.loadPasskeyUser(r)
	if err != nil {
		internalError(w, r, err)
		return
	}
	credential, err := rp.FinishRegistration(user, c.data, r)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, "passkey_invalid")
		return
	}
	data, err := json.Marshal(credential)
	if err != nil {
		internalError(w, r, err)
		return
	}
	key, err := s.store.AddPasskey(r.Context(), c.name, credential.ID, data)
	if err != nil {
		writeError(w, http.StatusConflict, "passkey_invalid")
		return
	}
	s.audit(r, "passkey.add", strconv.FormatInt(key.ID, 10), key.Name)
	writeJSON(w, http.StatusCreated, key)
}
func (s *server) deletePasskey(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct {
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("keyId"), 10, 64)
	err := s.store.DeletePasskey(r.Context(), id)
	if err == nil {
		s.audit(r, "passkey.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}
func (s *server) beginPasskeyLogin(w http.ResponseWriter, r *http.Request) {
	if !attempt(w, s.passkeyStarts, s.clientKey(r)) {
		return
	}
	rp, err := s.passkeyRP(r)
	if err != nil {
		writeError(w, http.StatusConflict, "passkey_unavailable")
		return
	}
	options, data, err := rp.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
	if err != nil {
		internalError(w, r, err)
		return
	}
	if s.savePasskeyCeremony(w, r, passkeyCeremony{data: *data, kind: "login", origin: rp.Config.RPOrigins[0]}) {
		writeJSON(w, http.StatusOK, options)
	}
}
func (s *server) finishPasskeyLogin(w http.ResponseWriter, r *http.Request) {
	if !attempt(w, s.logins, s.clientKey(r)) {
		return
	}
	rp, err := s.passkeyRP(r)
	if err != nil {
		writeError(w, http.StatusConflict, "passkey_unavailable")
		return
	}
	c, ok := s.takePasskeyCeremony(w, r, "login", "", rp)
	if !ok {
		return
	}
	user, keys, err := s.loadPasskeyUser(r)
	if err != nil {
		writeError(w, http.StatusUnauthorized, "passkey_invalid")
		return
	}
	handler := func(rawID, userHandle []byte) (webauthn.User, error) {
		if !bytes.Equal(userHandle, user.handle) {
			return nil, errors.New("unknown user")
		}
		for _, p := range keys {
			if bytes.Equal(p.CredentialID, rawID) {
				return user, nil
			}
		}
		return nil, errors.New("unknown credential")
	}
	_, credential, err := rp.FinishPasskeyLogin(handler, c.data, r)
	if err != nil || credential.Authenticator.CloneWarning {
		writeError(w, http.StatusUnauthorized, "passkey_invalid")
		return
	}
	data, err := json.Marshal(credential)
	if err != nil {
		internalError(w, r, err)
		return
	}
	var matched *store.Passkey
	for i := range keys {
		if bytes.Equal(keys[i].CredentialID, credential.ID) {
			matched = &keys[i]
			break
		}
	}
	if matched == nil {
		writeError(w, http.StatusUnauthorized, "passkey_invalid")
		return
	}
	if err := s.store.UpdatePasskey(r.Context(), matched.ID, matched.Data, data); err != nil {
		writeError(w, http.StatusUnauthorized, "passkey_invalid")
		return
	}
	s.logins.Reset(s.clientKey(r))
	s.passkeyStarts.Reset(s.clientKey(r))
	s.audit(r, "auth.passkey.login", strconv.FormatInt(matched.ID, 10), "")
	s.startSession(w, r, http.StatusOK, user.admin)
}
