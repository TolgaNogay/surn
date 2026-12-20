package server

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"sync"
	"time"

	"kloudera/internal/auth"
	"kloudera/internal/store"
)

const (
	sessionCookie = "kloudera_session"
	sessionLife   = 30 * 24 * time.Hour
)

type userBody struct {
	FullName string `json:"fullName"`
	Username string `json:"username"`
	Email    string `json:"email"`
}

func userOf(a store.Admin) userBody { return userBody{a.FullName, a.Username, a.Email} }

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
	closed := func() { writeError(w, http.StatusConflict, "Kayıt kapalı, admin hesabı zaten var.") }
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
		writeError(w, http.StatusForbidden, "Kayıt linki geçersiz.")
		return
	}
	form, fields := in.Registration.Validate()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{"Formdaki hataları düzelt.", fields})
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
	var in struct{ Login, Password string }
	if !s.readJSON(w, r, &in) {
		return
	}
	key := clientKey(r.RemoteAddr)
	if ok, retry := s.logins.Allowed(key); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(retry.Seconds())+1))
		minutes := int(math.Ceil(retry.Minutes()))
		writeError(w, http.StatusTooManyRequests, fmt.Sprintf("Çok fazla hatalı deneme. %d dakika sonra tekrar dene.", minutes))
		return
	}
	// Count the attempt before the slow check, so parallel guesses cannot slip through.
	s.logins.Fail(key)

	admin, err := s.store.AdminByLogin(r.Context(), strings.ToLower(strings.TrimSpace(in.Login)))
	known := err == nil
	if errors.Is(err, store.ErrNotFound) {
		admin.PasswordHash = dummyHash()
	} else if err != nil {
		internalError(w, r, err)
		return
	}
	s.hashing <- struct{}{}
	match := auth.VerifyPassword(admin.PasswordHash, in.Password)
	<-s.hashing
	if !known || !match {
		// The typed name is left out: people sometimes type their password there.
		log.Printf("login failed from %s", key)
		writeError(w, http.StatusUnauthorized, "Kullanıcı adı veya şifre yanlış.")
		return
	}
	s.logins.Reset(key)
	log.Printf("login succeeded from %s", key)
	if err := s.store.DeleteExpiredSessions(r.Context(), time.Now()); err != nil {
		log.Printf("delete expired sessions: %v", err)
	}
	s.startSession(w, r, http.StatusOK, admin)
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		if err := s.store.DeleteSession(r.Context(), hashToken(c.Value)); err != nil {
			internalError(w, r, err)
			return
		}
	}
	setCookie(w, r, "", -1)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) me(w http.ResponseWriter, r *http.Request) {
	valid := false
	if c, err := r.Cookie(sessionCookie); err == nil {
		if valid, err = s.store.SessionValid(r.Context(), hashToken(c.Value), time.Now()); err != nil {
			internalError(w, r, err)
			return
		}
	}
	if !valid {
		writeError(w, http.StatusUnauthorized, "Oturum açman gerekiyor.")
		return
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, userOf(admin))
}

func (s *server) startSession(w http.ResponseWriter, r *http.Request, status int, admin store.Admin) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		internalError(w, r, err)
		return
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.CreateSession(r.Context(), hashToken(token), time.Now().Add(sessionLife)); err != nil {
		internalError(w, r, err)
		return
	}
	setCookie(w, r, token, int(sessionLife.Seconds()))
	writeJSON(w, status, userOf(admin))
}

func setCookie(w http.ResponseWriter, r *http.Request, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: value, Path: "/", MaxAge: maxAge,
		HttpOnly: true, Secure: r.TLS != nil, SameSite: http.SameSiteLaxMode,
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
