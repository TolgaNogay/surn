// Package server exposes the JSON API and the embedded panel.
package server

import (
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"time"

	"kloudera/internal/auth"
	"kloudera/internal/store"
)

const maxBody = 64 << 10

type server struct {
	store   *store.Store
	dataDir string
	logins  *auth.Limiter
	hashing chan struct{} // bounds concurrent Argon2 runs, 19 MiB each
}

func New(st *store.Store, dataDir string, panel fs.FS) http.Handler {
	s := &server{
		store:   st,
		dataDir: dataDir,
		logins:  auth.NewLimiter(10, 15*time.Minute, time.Now),
		hashing: make(chan struct{}, 4),
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/setup", s.setup)
	mux.HandleFunc("POST /api/register", s.register)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, "Böyle bir adres yok.")
	})
	mux.Handle("/", static(panel))

	crossOrigin := http.NewCrossOriginProtection()
	crossOrigin.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusForbidden, "Başka bir siteden gelen istek reddedildi.")
	}))
	return securityHeaders(crossOrigin.Handler(mux))
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer") // the setup code is part of a URL
		h.Set("Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
		next.ServeHTTP(w, r)
	})
}

type errorBody struct {
	Error  string            `json:"error"`
	Fields map[string]string `json:"fields,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, errorBody{Error: message})
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
	writeError(w, http.StatusInternalServerError, "Sunucuda bir hata oluştu.")
}

// readJSON decodes the body into v. On failure it answers the request and returns false.
func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "İstek JSON olmalı.")
		return false
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	err := dec.Decode(v)
	if err == nil {
		if _, next := dec.Token(); !errors.Is(next, io.EOF) {
			err = errors.New("trailing data")
		}
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, "İstek okunamadı.")
		return false
	}
	return true
}
