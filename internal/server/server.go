// Package server exposes the JSON API and the embedded panel.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"log"
	"mime"
	"net/http"
	"net/mail"
	"net/netip"
	"strings"
	"sync"
	"time"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/deployer"
	"surn/internal/monitor"
	"surn/internal/problem"
	"surn/internal/store"
	"surn/internal/updater"
)

const maxBody = 64 << 10

// maxAppBody leaves room for the largest app field accepted by validation (a
// 256 KiB composeYaml) even when JSON escaping expands it.
const maxAppBody = 1 << 20

type Options struct {
	Updater        *updater.Manager
	TrustedProxies []netip.Prefix
	TrustedOrigin  string
	BodyTimeout    time.Duration
}

type server struct {
	updater        *updater.Manager
	monitor        *monitor.Monitor
	store          *store.Store
	deploys        *deployer.Deployer
	dataDir        string
	logins         *auth.Limiter // wrong passwords per address
	codes          *auth.Limiter // wrong second-step codes, see codeKey
	webhooks       *auth.Limiter // failed webhook attempts per address
	hashing        chan struct{} // bounds concurrent Argon2 runs, 19 MiB each
	trustedProxies []netip.Prefix
	trustedOrigin  string

	terminals       chan struct{}
	bodyTimeout     time.Duration
	ipDetector      func(context.Context) (string, string)
	versionChecker  func(context.Context, string) (string, error)
	updateMu        sync.Mutex
	updateAttempt   time.Time
	oauthClient     *http.Client
	smtpTestSender  func(context.Context, string, int, string, string, int, string, string, *mail.Address, []string, string, string, string) error
	backupHooks     backup.Hooks
	fullBackupHooks backup.FullHooks
	mailHooks       mailHooks
	cfHooks         cloudflareHooks
	containerHooks  containerHooks
	addonHooks      addonHooks
	dnsLookup       func(context.Context, string) ([]string, error)
	passkeyMu       sync.Mutex
	passkeySessions map[string]passkeyCeremony
	passkeyStarts   *auth.Limiter
}

func New(st *store.Store, deploys *deployer.Deployer, dataDir string, panel fs.FS, m *monitor.Monitor) http.Handler {
	return NewWithOptions(st, deploys, dataDir, panel, m, Options{})
}

func NewWithOptions(st *store.Store, deploys *deployer.Deployer, dataDir string, panel fs.FS, m *monitor.Monitor, opts Options) http.Handler {
	timeout := opts.BodyTimeout
	if timeout <= 0 {
		timeout = 10 * time.Second
	}
	s := newServer(st, deploys, dataDir, timeout)
	s.monitor = m
	s.updater = opts.Updater
	s.trustedProxies = opts.TrustedProxies
	s.trustedOrigin = opts.TrustedOrigin
	return s.handler(panel)
}

func newServer(st *store.Store, deploys *deployer.Deployer, dataDir string, bodyTimeout time.Duration) *server {
	return &server{monitor: &monitor.Monitor{},
		store:         st,
		deploys:       deploys,
		dataDir:       dataDir,
		logins:        auth.NewLimiter(10, 15*time.Minute, time.Now),
		codes:         auth.NewLimiter(10, 15*time.Minute, time.Now),
		webhooks:      auth.NewLimiter(30, time.Minute, time.Now),
		passkeyStarts: auth.NewLimiter(30, 15*time.Minute, time.Now),
		hashing:       make(chan struct{}, 4),

		terminals:      make(chan struct{}, 4),
		bodyTimeout:    bodyTimeout,
		versionChecker: githubReleaseVersion,
	}
}

func (s *server) handler(panel fs.FS) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/setup", s.setup)
	mux.HandleFunc("POST /api/register", s.register)
	mux.HandleFunc("GET /api/team/invite", s.lookupTeamInviteHandler)
	mux.HandleFunc("POST /api/team/invite/accept", s.acceptTeamInviteHandler)
	mux.HandleFunc("POST /api/login", s.login)
	mux.HandleFunc("GET /api/passkeys/status", s.passkeyStatus)
	mux.HandleFunc("GET /api/passkeys", s.passkeys)
	mux.HandleFunc("POST /api/passkeys/register/begin", s.beginPasskeyRegistration)
	mux.HandleFunc("POST /api/passkeys/register/finish", s.finishPasskeyRegistration)
	mux.HandleFunc("DELETE /api/passkeys/{keyId}", s.deletePasskey)
	mux.HandleFunc("POST /api/passkeys/login/begin", s.beginPasskeyLogin)
	mux.HandleFunc("POST /api/passkeys/login/finish", s.finishPasskeyLogin)
	mux.HandleFunc("GET /api/auth/providers", s.publicAuthProviders)
	mux.HandleFunc("GET /auth/{provider}", s.oauthStart)
	mux.HandleFunc("GET /auth/{provider}/callback", s.oauthCallback)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("GET /api/me", s.me)
	mux.HandleFunc("PUT /api/me", s.updateProfile)
	mux.HandleFunc("GET /api/avatar", s.avatar)
	mux.HandleFunc("PUT /api/avatar", s.setAvatar)
	mux.HandleFunc("DELETE /api/avatar", s.deleteAvatar)
	mux.HandleFunc("GET /api/2fa", s.twoFactor)
	mux.HandleFunc("POST /api/2fa/setup", s.setupTwoFactor)
	mux.HandleFunc("POST /api/2fa/enable", s.enableTwoFactor)
	mux.HandleFunc("POST /api/2fa/disable", s.disableTwoFactor)
	mux.HandleFunc("POST /api/password", s.changePassword)
	mux.HandleFunc("GET /api/terminal/{target}", s.terminal)
	mux.HandleFunc("POST /api/webhooks/deploy/{token}", s.triggerWebhook)
	mux.HandleFunc("POST /api/webhooks/github", s.githubWebhookHandler)
	mux.HandleFunc("GET /mcp", s.mcpHandler)
	mux.HandleFunc("POST /mcp", s.mcpHandler)
	s.projectRoutes(mux)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, problem.UnknownAddress)
	})
	mux.Handle("/", static(panel))

	crossOrigin := http.NewCrossOriginProtection()
	if s.trustedOrigin != "" {
		if err := crossOrigin.AddTrustedOrigin(s.trustedOrigin); err != nil {
			log.Printf("ignored trusted origin %q: %v", s.trustedOrigin, err)
		}
	}
	crossOrigin.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusForbidden, problem.CrossOrigin)
	}))
	return s.securityHeaders(contentPolicy(panel), crossOrigin.Handler(mux))
}

func (s *server) securityHeaders(policy string, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Robots-Tag", "noindex, nofollow")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer") // the setup code is part of a URL
		isAddonUI := strings.HasPrefix(r.URL.Path, "/api/addons/") && (strings.HasSuffix(r.URL.Path, "/ui") || strings.Contains(r.URL.Path, "/ui/"))
		if (strings.HasPrefix(r.URL.Path, "/api/") && !isAddonUI) || r.URL.Path == "/mcp" {
			h.Set("Content-Security-Policy", "default-src 'none'")
		} else if !isAddonUI {
			h.Set("Content-Security-Policy", policy)
		}
		if s.isHTTPS(r) {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}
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
	return s.readJSONLimit(w, r, v, maxBody)
}

// readJSONLimit is readJSON with an explicit body limit for payloads allowed to
// exceed the default cap.
func (s *server) readJSONLimit(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, problem.JSONNeeded)
		return false
	}
	// A body that trickles in must not hold the connection open. Unsupported only in tests.
	// After a failure the deadline stays, as net/http still drains the body before answering.
	conn := http.NewResponseController(w)
	conn.SetReadDeadline(time.Now().Add(s.bodyTimeout))
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, limit))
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
