// Package cli implements the surn commands.
package cli

import (
	"bufio"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"golang.org/x/term"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/deployer"
	"surn/internal/docker"
	"surn/internal/monitor"
	"surn/internal/notify"
	"surn/internal/panel"
	"surn/internal/problem"
	"surn/internal/server"
	"surn/internal/store"
	"surn/internal/updater"
	"surn/internal/version"
)

// The terminal speaks English only: a fresh server rarely knows the language of its owner.
const usage = `Usage: surn <command>

  serve            Starts the panel
  version          Prints the installed version
  setup-link       Shows the link for the first registration
  reset-password   Changes the admin password and signs out everywhere
  disable-2fa      Turns off two-factor login (when the phone and recovery codes are lost)

Settings (environment variables):
  SURN_ADDR             Address to listen on (default 127.0.0.1:8000)
  SURN_DATA_DIR         Data directory
  SURN_URL              Panel address to show in links (e.g. https://panel.example.com)
  SURN_TRUSTED_PROXIES  Comma-separated reverse proxy IPs/CIDRs (or loopback, private)
  SURN_TLS_CERT         Path to TLS certificate PEM file for direct HTTPS
  SURN_TLS_KEY          Path to TLS private key PEM file for direct HTTPS
  SURN_HTTP_PORT        Port for the websites (default 80)
  SURN_HTTPS_PORT       Port for the websites with HTTPS (default 443)
`

type app struct {
	addr, dataDir string
	url           string // how the panel is reached, when that differs from addr
	env           func(string) string
	stdin         io.Reader
	stdout        io.Writer
}

// lockWait is how long a new panel waits for the one before it. Short in tests.
var lockWait = 10 * time.Second

// Run executes one command and returns the process exit code:
// 0 for success, 1 for a failure and 2 for wrong usage.
func Run(ctx context.Context, args []string, env func(string) string, stdin io.Reader, stdout, stderr io.Writer) int {
	if len(args) == 1 && args[0] == "version" {
		fmt.Fprintln(stdout, version.Current)
		return 0
	}
	a := &app{addr: env("SURN_ADDR"), dataDir: env("SURN_DATA_DIR"), url: strings.TrimRight(env("SURN_URL"), "/"), env: env, stdin: stdin, stdout: stdout}
	commands := map[string]func(context.Context, *store.Store) error{
		"serve":          a.serve,
		"setup-link":     a.setupLink,
		"reset-password": a.resetPassword,
		"disable-2fa":    a.disableTwoFactor,
	}
	if len(args) != 1 || commands[args[0]] == nil {
		fmt.Fprint(stderr, usage)
		return 2
	}
	if a.addr == "" {
		a.addr = "127.0.0.1:8000"
	}
	if err := a.withStore(ctx, args[0] == "serve" || args[0] == "setup-link", commands[args[0]]); err != nil {
		fmt.Fprintln(stderr, "Error:", err)
		return 1
	}
	return 0
}

// noAdmin names the directory, since looking in the wrong one is the likely cause.
func (a *app) noAdmin() error {
	return fmt.Errorf("there is no admin account in %s. If the panel uses another data directory, set the same SURN_DATA_DIR. "+
		"If you have not registered yet, run `surn setup-link`", a.dataDir)
}

func (a *app) withStore(ctx context.Context, create bool, command func(context.Context, *store.Store) error) error {
	if a.dataDir == "" {
		dir, err := defaultDataDir()
		if err != nil {
			return err
		}
		a.dataDir = dir
	}
	db := filepath.Join(a.dataDir, "surn.db")
	if !create {
		if _, err := os.Stat(db); errors.Is(err, fs.ErrNotExist) {
			return a.noAdmin()
		}
	}
	if err := os.MkdirAll(a.dataDir, 0o700); err != nil {
		return fmt.Errorf("cannot open the data directory: %w", err)
	}
	st, err := store.Open(db)
	if err != nil {
		return fmt.Errorf("cannot open the database: %w", err)
	}
	defer st.Close()
	return command(ctx, st)
}

func defaultDataDir() (string, error) {
	if runtime.GOOS == "linux" {
		return "/var/lib/surn", nil
	}
	home, err := os.UserHomeDir()
	return filepath.Join(home, ".surn"), err
}

func (a *app) serve(ctx context.Context, st *store.Store) error {
	tlsCert := strings.TrimSpace(a.env("SURN_TLS_CERT"))
	tlsKey := strings.TrimSpace(a.env("SURN_TLS_KEY"))
	if (tlsCert == "") != (tlsKey == "") {
		return errors.New("both SURN_TLS_CERT and SURN_TLS_KEY must be set together")
	}
	var tlsCfg *tls.Config
	if tlsCert != "" {
		cert, err := tls.LoadX509KeyPair(tlsCert, tlsKey)
		if err != nil {
			return fmt.Errorf("cannot load TLS key pair: %w", err)
		}
		tlsCfg = &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12}
	}
	proxySpec := a.env("SURN_TRUSTED_PROXIES")
	if strings.TrimSpace(proxySpec) == "" && strings.HasPrefix(strings.ToLower(a.url), "https://") && !isPublic(a.addr) {
		proxySpec = "loopback"
	}
	proxies, err := server.ParseTrustedProxies(proxySpec)
	if err != nil {
		return fmt.Errorf("invalid SURN_TRUSTED_PROXIES: %w", err)
	}
	var trustedOrigin string
	if a.url != "" {
		if u, err := url.Parse(a.url); err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != "" {
			trustedOrigin = u.Scheme + "://" + u.Host
		}
	}

	unlock, err := a.lock(ctx)
	if err != nil {
		return err
	}
	defer unlock()
	deploys, err := a.deployer(ctx, st)
	if err != nil {
		return err
	}
	has, err := st.HasAdmin(ctx)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", a.addr)
	if err != nil {
		return fmt.Errorf("cannot listen on %s, another program may be using it: %w", a.addr, err)
	}
	metrics := &monitor.Monitor{}
	updates, err := updater.New(a.dataDir, version.Current, func(ctx context.Context, path string) error { return st.VacuumInto(ctx, path) })
	if err != nil {
		fmt.Fprintf(a.stdout, "Panel updates disabled: %v\n", err)
	}
	handler := server.NewWithOptions(st, deploys, a.dataDir, panel.FS(), metrics, server.Options{
		TrustedProxies: proxies,
		TrustedOrigin:  trustedOrigin,
		Updater:        updates,
	})
	srv := &http.Server{
		Handler:           handler,
		TLSConfig:         tlsCfg,
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    64 << 10,
	}
	panelAddr := a.panelURL(listener.Addr().String(), tlsCfg != nil)
	if !has {
		link, err := a.registerLink(panelAddr)
		if err != nil {
			listener.Close()
			return err
		}
		fmt.Fprintf(a.stdout, "Open this link to create the admin account:\n\n  %s\n\n", link)
	}
	if isPublic(listener.Addr().String()) && tlsCfg == nil {
		fmt.Fprint(a.stdout, "WARNING: The panel can be reached from the network and the connection is not encrypted (HTTP). Do not expose it to the internet like this.\n\n")
	}
	fmt.Fprintf(a.stdout, "Panel: %s\n", panelAddr)

	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	delivered := make(chan struct{})
	go func() { notify.Run(ctx, st, a.dataDir); close(delivered) }()
	sampled := make(chan struct{})
	go func() { metrics.Run(ctx, st, a.dataDir); close(sampled) }()
	stopped := make(chan struct{})
	go func() { deploys.Run(ctx); close(stopped) }()
	backedUp := make(chan struct{})
	go func() { backup.RunLoop(ctx, st, a.dataDir); close(backedUp) }()
	updated := make(chan struct{})
	go func() {
		if updates != nil {
			updates.Run(ctx)
		}
		close(updated)
	}()
	defer func() {
		cancel()
		<-sampled
		<-delivered
		<-backedUp
		<-updated
		select {
		case <-stopped:
		case <-time.After(10 * time.Second): // what it leaves behind is repaired at the next start
		}
	}()

	failed := make(chan error, 1)
	go func() {
		if tlsCfg != nil {
			failed <- srv.ServeTLS(listener, "", "")
			return
		}
		failed <- srv.Serve(listener)
	}()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// Give open requests a moment, then close whatever is left.
	stopCtx, done := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer done()
	if err := srv.Shutdown(stopCtx); err != nil {
		return srv.Close()
	}
	return nil
}

// lock keeps a second panel away from the data directory, as both would remove each
// other's containers. The one before may need a moment to stop.
func (a *app) lock(ctx context.Context) (unlock func(), err error) {
	f, err := os.OpenFile(filepath.Join(a.dataDir, "lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	for range 50 {
		if err = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err == nil {
			return func() { f.Close() }, nil
		}
		select {
		case <-ctx.Done():
			f.Close()
			return nil, ctx.Err()
		case <-time.After(lockWait / 50):
		}
	}
	f.Close()
	return nil, fmt.Errorf("another panel already runs with the data directory %s", a.dataDir)
}

func (a *app) deployer(ctx context.Context, st *store.Store) (*deployer.Deployer, error) {
	id, err := st.InstanceID(ctx)
	if err != nil {
		return nil, err
	}
	dir, err := filepath.Abs(a.dataDir) // Docker takes no relative paths
	if err != nil {
		return nil, err
	}
	engine := docker.New(id)
	caddy := &docker.Caddy{Docker: engine, Dir: filepath.Join(dir, "caddy")}
	if domain := panelDomain(a.url); domain != "" {
		caddy.PanelDomain = domain
		caddy.PanelUpstream = "host.docker.internal:" + panelPort(a.addr)
	}
	if runtime.GOOS == "darwin" {
		caddy.BindIP = "127.0.0.1" // a computer for trying things out, not a server
	}
	if caddy.HTTPPort, err = a.port("SURN_HTTP_PORT", 80); err != nil {
		return nil, err
	}
	if caddy.HTTPSPort, err = a.port("SURN_HTTPS_PORT", 443); err != nil {
		return nil, err
	}
	return deployer.New(st, engine, caddy, dir, deployer.Usual), nil
}

func panelDomain(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || net.ParseIP(u.Hostname()) != nil {
		return ""
	}
	return u.Hostname()
}

func panelPort(addr string) string {
	_, port, err := net.SplitHostPort(addr)
	if err != nil || port == "" {
		return "8000"
	}
	return port
}

func (a *app) port(name string, usual int) (int, error) {
	text := a.env(name)
	if text == "" {
		return usual, nil
	}
	port, err := strconv.ParseUint(text, 10, 16)
	if err != nil || port == 0 {
		return 0, fmt.Errorf("%s must be a number from 1 to 65535, not %q", name, text)
	}
	return int(port), nil
}

func (a *app) setupLink(ctx context.Context, st *store.Store) error {
	has, err := st.HasAdmin(ctx)
	if err != nil {
		return err
	}
	if has {
		return errors.New("registration is closed, the admin account exists. If you forgot the password, run `surn reset-password`")
	}
	link, err := a.registerLink(a.panelURL(a.addr, false))
	if err != nil {
		return err
	}
	fmt.Fprintln(a.stdout, link)
	return nil
}

func (a *app) registerLink(panelURL string) (string, error) {
	code, err := auth.LoadOrCreateSetupCode(a.dataDir)
	return panelURL + "/register?code=" + code, err
}

var passwordProblems = map[problem.Code]string{
	problem.PasswordWeak:     "the password needs at least 12 characters, with an uppercase letter, a lowercase letter, a digit and a symbol",
	problem.PasswordLong:     "the password can have at most 128 characters",
	problem.PasswordMismatch: "the passwords are not the same",
}

func (a *app) resetPassword(ctx context.Context, st *store.Store) error {
	admin, err := st.Admin(ctx)
	if errors.Is(err, store.ErrNotFound) {
		return a.noAdmin()
	}
	if err != nil {
		return err
	}
	fmt.Fprintf(a.stdout, "Choose a new password for %s.\n", admin.Username)
	ask := a.passwordReader(ctx)
	password, err := ask("New password: ")
	if err != nil {
		return err
	}
	confirm, err := ask("Repeat new password: ")
	if err != nil {
		return err
	}
	fields := auth.CheckPassword(password, confirm)
	for _, name := range []string{"password", "passwordConfirm"} {
		if fields[name] != "" {
			return errors.New(passwordProblems[fields[name]])
		}
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	if err := st.SetPassword(ctx, hash); err != nil {
		return err
	}
	fmt.Fprintln(a.stdout, "Password changed, all sessions are signed out.")
	if tf, err := st.TwoFactor(ctx); err != nil {
		return err
	} else if tf.Secret != nil {
		fmt.Fprintln(a.stdout, "Signing in still needs a verification code. Without your phone and recovery codes, run `surn disable-2fa`.")
	}
	return nil
}

func (a *app) disableTwoFactor(ctx context.Context, st *store.Store) error {
	tf, err := st.TwoFactor(ctx)
	if errors.Is(err, store.ErrNotFound) {
		return a.noAdmin()
	}
	if err != nil {
		return err
	}
	if tf.Secret == nil {
		fmt.Fprintln(a.stdout, "Two-factor login is already off.")
		return nil
	}
	if err := st.DisableTwoFactor(ctx); err != nil {
		return err
	}
	fmt.Fprintln(a.stdout, "Two-factor login is off. Your password alone is enough now, so remember to turn it on again in the panel.")
	return nil
}

// passwordReader hides typing on a terminal and reads plain lines otherwise.
func (a *app) passwordReader(ctx context.Context) func(prompt string) (string, error) {
	if f, ok := a.stdin.(*os.File); ok && term.IsTerminal(int(f.Fd())) {
		return func(prompt string) (string, error) { return a.readHidden(ctx, int(f.Fd()), prompt) }
	}
	lines := bufio.NewReader(a.stdin)
	return func(string) (string, error) {
		line, err := lines.ReadString('\n')
		if errors.Is(err, io.EOF) && line != "" {
			err = nil
		}
		if err != nil {
			return "", errors.New("cannot read the password")
		}
		return strings.TrimRight(line, "\r\n"), nil
	}
}

// readHidden stops on Ctrl-C and turns echo back on, which a blocked
// term.ReadPassword cannot do by itself.
func (a *app) readHidden(ctx context.Context, fd int, prompt string) (string, error) {
	before, err := term.GetState(fd)
	if err != nil {
		return "", err
	}
	fmt.Fprint(a.stdout, prompt)
	defer fmt.Fprintln(a.stdout)
	type result struct {
		line []byte
		err  error
	}
	done := make(chan result, 1)
	go func() {
		line, err := term.ReadPassword(fd)
		done <- result{line, err}
	}()
	select {
	case r := <-done:
		return string(r.line), r.err
	case <-ctx.Done():
		term.Restore(fd, before)
		return "", errors.New("cancelled, the password did not change")
	}
}

// isPublic reports whether other machines can reach addr.
func isPublic(addr string) bool {
	ap, err := netip.ParseAddrPort(addr)
	return err != nil || !ap.Addr().IsLoopback()
}

func (a *app) panelURL(addr string, tlsEnabled bool) string {
	if a.url != "" {
		return a.url
	}
	scheme := "http"
	if tlsEnabled {
		scheme = "https"
	}
	return panelURLWithScheme(addr, scheme)
}

// panelURL turns a listen address into one that opens in a browser on this machine.
func panelURL(addr string) string {
	return panelURLWithScheme(addr, "http")
}

func panelURLWithScheme(addr, scheme string) string {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return scheme + "://" + addr
	}
	ip, err := netip.ParseAddr(host)
	if host == "" || err == nil && (ip.IsLoopback() || ip.IsUnspecified()) {
		host = "localhost"
	}
	return scheme + "://" + net.JoinHostPort(host, port)
}
