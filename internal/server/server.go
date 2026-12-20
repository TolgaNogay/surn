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

	"surn/internal/auth"
	"surn/internal/deployer"
	"surn/internal/problem"
	"surn/internal/store"
)

const maxBody = 64 << 10

type server struct {
	store   *store.Store
	deploys *deployer.Deployer
	dataDir string
	logins  *auth.Limiter // wrong passwords per address
	codes   *auth.Limiter // wrong second-step codes, see codeKey
	hashing chan struct{} // bounds concurrent Argon2 runs, 19 MiB each

	bodyTimeout time.Duration
}

func New(st *store.Store, deploys *deployer.Deployer, dataDir string, panel fs.FS) http.Handler {
	return newServer(st, deploys, dataDir, 10*time.Second).handler(panel)
}

func newServer(st *store.Store, deploys *deployer.Deployer, dataDir string, bodyTimeout time.Duration) *server {
	return &server{
		store:   st,
		deploys: deploys,
		dataDir: dataDir,
		logins:  auth.NewLimiter(10, 15*time.Minute, time.Now),
		codes:   auth.NewLimiter(10, 15*time.Minute, time.Now),
		hashing: make(chan struct{}, 4),

		bodyTimeout: bodyTimeout,
	}
}

func (s *server) handler(panel fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/setup", s.setup)
	mux.HandleFunc("POST /api/register", s.register)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("GET /api/avatar", s.avatar)
	mux.HandleFunc("PUT /api/avatar", s.setAvatar)
	mux.HandleFunc("DELETE /api/avatar", s.deleteAvatar)
	mux.HandleFunc("GET /api/2fa", s.twoFactor)
	mux.HandleFunc("POST /api/2fa/setup", s.setupTwoFactor)
	mux.HandleFunc("POST /api/2fa/enable", s.enableTwoFactor)
	mux.HandleFunc("POST /api/2fa/disable", s.disableTwoFactor)
	s.projectRoutes(mux)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, problem.UnknownAddress)
	})
	mux.Handle("/", static(panel))

	crossOrigin := http.NewCrossOriginProtection()
	crossOrigin.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusForbidden, problem.CrossOrigin)
	}))
	return securityHeaders(contentPolicy(panel), crossOrigin.Handler(mux))
}

func securityHeaders(policy string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer") // the setup code is part of a URL
		h.Set("Content-Security-Policy", policy)
		next.ServeHTTP(w, r)
	})
}

type errorBody struct {
	Error      problem.Code            `json:"error"`
	Fields     map[string]problem.Code `json:"fields,omitempty"`
	Minutes    int                     `json:"minutes,omitempty"`    // how long to wait after too many attempts
	CodeNeeded bool                    `json:"codeNeeded,omitempty"` // the password was right, the second step is missing
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func writeError(w http.ResponseWriter, status int, code problem.Code) {
	writeJSON(w, status, errorBody{Error: code})
}

func fieldError(w http.ResponseWriter, field string, code problem.Code) {
	writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: code, Fields: map[string]problem.Code{field: code}})
}

func internalError(w http.ResponseWriter, r *http.Request, err error) {
	log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
	writeError(w, http.StatusInternalServerError, problem.Internal)
}

// readJSON decodes the body into v. On failure it answers the request and returns false.
func (s *server) readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, problem.JSONNeeded)
		return false
	}
	// A body that trickles in must not hold the connection open. Unsupported only in tests.
	// After a failure the deadline stays, as net/http still drains the body before answering.
	conn := http.NewResponseController(w)
	conn.SetReadDeadline(time.Now().Add(s.bodyTimeout))
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	err := dec.Decode(v)
	if err == nil {
		if _, next := dec.Token(); !errors.Is(next, io.EOF) {
			err = errors.New("trailing data")
		}
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, problem.RequestUnreadable)
		return false
	}
	conn.SetReadDeadline(time.Time{})
	return true
}
