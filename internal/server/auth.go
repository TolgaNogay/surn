package server

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"log"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/store"
)

const (
	sessionCookie = "surn_session"
	sessionLife   = 30 * 24 * time.Hour
)

type userBody struct {
	FullName string `json:"fullName"`
	Username string `json:"username"`
	Email    string `json:"email"`
	Avatar   string `json:"avatar"` // address of the profile photo, or empty
}

func userOf(a store.Admin) userBody {
	u := userBody{FullName: a.FullName, Username: a.Username, Email: a.Email}
	if a.AvatarID != "" {
		u.Avatar = "/api/avatar?v=" + a.AvatarID
	}
	return u
}

func (s *server) setup(w http.ResponseWriter, r *http.Request) {
	has, err := s.store.HasAdmin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"needed": !has})
}

func (s *server) register(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Code string `json:"code"`
		auth.Registration
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	closed := func() { writeError(w, http.StatusConflict, problem.RegistrationClosed) }
	has, err := s.store.HasAdmin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if has {
		closed()
		return
	}
	if !auth.SetupCodeMatches(s.dataDir, in.Code) {
		writeError(w, http.StatusForbidden, problem.LinkInvalid)
		return
	}
	form, fields := in.Registration.Validate()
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
	admin := store.Admin{FullName: form.FullName, Username: form.Username, Email: form.Email, PasswordHash: hash}
	switch err := s.store.CreateAdmin(r.Context(), admin); {
	case errors.Is(err, store.ErrAdminExists):
		closed()
		return
	case err != nil:
		internalError(w, r, err)
		return
	}
	// Harmless if it stays behind: registration is closed by the admin row.
	if err := auth.DeleteSetupCode(s.dataDir); err != nil {
		log.Printf("delete setup code: %v", err)
	}
	s.startSession(w, r, http.StatusCreated, admin)
}

// dummyHash makes a login for an unknown user take as long as one for a real user.
var dummyHash = sync.OnceValue(func() string {
	hash, err := auth.HashPassword("no such user")
	if err != nil {
		panic(err)
	}
	return hash
})

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	var in struct{ Login, Password, Code string }
	if !s.readJSON(w, r, &in) {
		return
	}
	key := s.clientKey(r)
	if !attempt(w, s.logins, key) {
		return
	}

	loginStr := strings.ToLower(strings.TrimSpace(in.Login))
	admin, err := s.store.AdminByLogin(r.Context(), loginStr)
	var member store.TeamMember
	isMember := false
	known := err == nil
	if errors.Is(err, store.ErrNotFound) {
		m, merr := s.store.TeamMemberByLogin(r.Context(), loginStr)
		if merr == nil {
			member = m
			isMember = true
			known = true
			admin.PasswordHash = m.PasswordHash
		} else if errors.Is(merr, store.ErrNotFound) {
			admin.PasswordHash = dummyHash()
		} else {
			internalError(w, r, merr)
			return
		}
	} else if err != nil {
		internalError(w, r, err)
		return
	}
	if match := s.passwordMatches(admin.PasswordHash, in.Password); !known || !match {
		// The typed name is left out: people sometimes type their password there.
		s.store.Notify(r.Context(), "denied", key)
		s.store.RecordAudit(r.Context(), "login.fail", "", key, "")
		log.Printf("login failed from %s", key)
		writeError(w, http.StatusUnauthorized, problem.LoginWrong)
		return
	}
	if isMember {
		s.logins.Reset(key)
		s.store.Notify(r.Context(), "login", key)
		s.store.RecordAudit(r.Context(), "login.ok", member.Email, key, "")
		if err := s.store.DeleteExpiredSessions(r.Context(), time.Now()); err != nil {
			log.Printf("delete expired sessions: %v", err)
		}
		s.startMemberSession(w, r, http.StatusOK, member)
		return
	}
	tf, err := s.store.TwoFactor(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	team, err := s.store.TeamSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if team.TwoFactorPolicy == "required" && tf.Secret == nil {
		writeError(w, http.StatusForbidden, problem.TwoFactorRequired)
		return
	}
	if tf.Secret != nil {
		if withoutSpaces(in.Code) == "" {
			writeJSON(w, http.StatusUnauthorized, errorBody{Error: problem.CodeNeeded, CodeNeeded: true})
			return
		}
		switch result, err := s.useCode(w, r.Context(), tf.Secret, in.Code); {
		case err != nil:
			internalError(w, r, err)
			return
		case result == codeBlocked:
			return
		case result == codeWrong:
			log.Printf("login with the right password but a wrong code from %s", key)
			writeJSON(w, http.StatusUnauthorized, errorBody{Error: problem.CodeWrong, CodeNeeded: true})
			return
		}
	}
	s.logins.Reset(key)
	s.store.Notify(r.Context(), "login", key)
	s.store.RecordAudit(r.Context(), "login.ok", "", key, "")
	log.Printf("login succeeded from %s", key)
	if err := s.store.DeleteExpiredSessions(r.Context(), time.Now()); err != nil {
		log.Printf("delete expired sessions: %v", err)
	}
	s.startSession(w, r, http.StatusOK, admin)
}

func (s *server) passwordMatches(hash, password string) bool {
	s.hashing <- struct{}{}
	defer func() { <-s.hashing }()
	return auth.VerifyPassword(hash, password)
}

// attempt counts a guess before it is checked, so parallel guesses cannot slip through.
// The caller resets the key after a right one. When there were too many, it answers
// the request and returns false.
func attempt(w http.ResponseWriter, l *auth.Limiter, key string) bool {
	if ok, retry := l.Allowed(key); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
		minutes := int(math.Ceil(retry.Minutes()))
		writeJSON(w, http.StatusTooManyRequests, errorBody{Error: problem.TooManyAttempts, Minutes: minutes})
		return false
	}
	l.Fail(key)
	return true
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		if err := s.store.DeleteSession(r.Context(), hashToken(c.Value)); err != nil {
			internalError(w, r, err)
			return
		}
	}
	setCookie(w, s.isHTTPS(r), "", -1)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// session returns the token hash of the signed-in user, or answers the request and returns false.
func (s *server) session(w http.ResponseWriter, r *http.Request) (tokenHash []byte, ok bool) {
	level := accessAdmin
	if c, err := r.Cookie(sessionCookie); err == nil {
		tokenHash = hashToken(c.Value)
		memberID, valid, err := s.store.SessionMemberID(r.Context(), tokenHash, time.Now())
		if err != nil {
			internalError(w, r, err)
			return nil, false
		}
		ok = valid
		if valid && memberID > 0 {
			member, err := s.store.TeamMemberByID(r.Context(), memberID)
			switch {
			case err == nil:
				level = accessForRole(member.Role)
			case errors.Is(err, store.ErrNotFound):
				ok = false
			default:
				internalError(w, r, err)
				return nil, false
			}
		}
	}
	if !ok {
		if authHeader := strings.TrimSpace(r.Header.Get("Authorization")); strings.HasPrefix(authHeader, "Bearer surn_") {
			rawToken := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
			if rawToken != "" {
				adv, err := s.store.AdvancedSettings(r.Context())
				if err != nil {
					internalError(w, r, err)
					return nil, false
				}
				if adv.APIAccess == "enabled" {
					tokenHash = hashToken(rawToken)
					ip, _ := s.clientIP(r)
					if key, valid, err := s.store.LookupAPIKeyByHash(r.Context(), tokenHash, time.Now(), ip.String()); err != nil {
						internalError(w, r, err)
						return nil, false
					} else if valid {
						ok = true
						level = accessForScopes(key.Scopes)
					}
				}
			}
		}
	}
	if ok && !level.allows(r) {
		writeError(w, http.StatusForbidden, problem.Forbidden)
		return nil, false
	}
	if !ok && !redirectAddonLogin(w, r) && !redirectMCPLogin(w, r) {
		writeError(w, http.StatusUnauthorized, problem.SessionNeeded)
	}
	return tokenHash, ok
}

func (s *server) me(w http.ResponseWriter, r *http.Request) {
	tokenHash, ok := s.session(w, r)
	if !ok {
		return
	}
	if len(tokenHash) > 0 {
		if memberID, valid, err := s.store.SessionMemberID(r.Context(), tokenHash, time.Now()); err == nil && valid && memberID > 0 {
			member, err := s.store.TeamMemberByID(r.Context(), memberID)
			if err == nil {
				writeJSON(w, http.StatusOK, userBody{FullName: member.Name, Username: member.Username, Email: member.Email})
				return
			}
		}
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, userOf(admin))
}

func (s *server) startMemberSession(w http.ResponseWriter, r *http.Request, status int, member store.TeamMember) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		internalError(w, r, err)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.CreateMemberSessionWithMeta(r.Context(), member.ID, hashToken(token), time.Now().Add(sessionLife), s.clientKey(r), r.UserAgent()); err != nil {
		internalError(w, r, err)
		return
	}
	setCookie(w, s.isHTTPS(r), token, int(sessionLife.Seconds()))
	writeJSON(w, status, userBody{FullName: member.Name, Username: member.Username, Email: member.Email})
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request, status int, admin store.Admin) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		internalError(w, r, err)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.CreateSessionWithMeta(r.Context(), hashToken(token), time.Now().Add(sessionLife), s.clientKey(r), r.UserAgent()); err != nil {
		internalError(w, r, err)
		return
	}
	setCookie(w, s.isHTTPS(r), token, int(sessionLife.Seconds()))
	writeJSON(w, status, userOf(admin))
}

func setCookie(w http.ResponseWriter, secure bool, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode,
	})
}

// hashToken lets the database hold sessions without holding usable tokens.
func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// clientKey identifies a client for rate limiting. One IPv6 user usually owns a
// whole /64, so those addresses count as one.
func clientKey(remoteAddr string) string {
	ap, err := netip.ParseAddrPort(remoteAddr)
	if err != nil {
		return remoteAddr
	}
	addr := ap.Addr().Unmap().WithZone("")
	if addr.Is4() {
		return addr.String()
	}
	prefix, _ := addr.Prefix(64)
	return prefix.String()
}
