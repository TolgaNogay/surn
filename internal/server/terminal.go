package server

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"slices"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/creack/pty"

	"surn/internal/problem"
)

type terminalTarget struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// Accept requests that are either local or addressed to the configured panel.
// The old loopback-only check broke terminals when the panel was opened through
// a public IP or a reverse proxy.
func (s *server) panelRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil && net.ParseIP(host).IsLoopback() {
		return true
	}
	if s.trustedOrigin == "" {
		return r.Host != ""
	}
	u, err := url.Parse(s.trustedOrigin)
	return err == nil && u.Host == s.requestHost(r)
}

func (s *server) requestHost(r *http.Request) string {
	peer, ok := parseRemoteIP(r.RemoteAddr)
	if ok && s.isTrustedProxy(peer) {
		if host := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Host"), ",")[0]); host != "" {
			return host
		}
	}
	return r.Host
}

func terminalTargets(ctx context.Context) ([]terminalTarget, error) {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "docker", "ps", "--no-trunc", "--format", "{{.ID}} {{.Names}}").Output()
	list := []terminalTarget{}
	for line := range strings.Lines(string(out)) {
		fields := strings.Fields(line)
		if len(fields) == 2 && len(fields[0]) == 64 {
			list = append(list, terminalTarget{fields[0], fields[1]})
		}
	}
	slices.SortFunc(list, func(a, b terminalTarget) int { return strings.Compare(a.Name, b.Name) })
	return list, err
}

func (s *server) targets(w http.ResponseWriter, r *http.Request) {
	if !s.panelRequest(r) {
		writeError(w, 403, problem.CrossOrigin)
		return
	}
	if _, ok := s.session(w, r); !ok {
		return
	}
	list, err := terminalTargets(r.Context())
	writeJSON(w, 200, map[string]any{"containers": list, "docker": err == nil})
}

func (s *server) terminalOrigin(r *http.Request) bool {
	if !s.panelRequest(r) {
		return false
	}
	origin := r.Header.Get("Origin")
	u, err := url.Parse(origin)
	if err != nil || u.Scheme != "http" && u.Scheme != "https" || origin != u.Scheme+"://"+u.Host {
		return false
	}
	if origin == "http://localhost:3000" && os.Getenv("SURN_URL") == origin {
		return true
	}
	return u.Host == s.requestHost(r) && ((u.Scheme == "https") == s.isHTTPS(r))
}

func (s *server) terminal(w http.ResponseWriter, r *http.Request) {
	if !s.terminalOrigin(r) {
		writeError(w, 403, problem.CrossOrigin)
		return
	}
	token, ok := s.session(w, r)
	if !ok {
		return
	}
	key := s.clientKey(r)
	if !attempt(w, s.logins, key) {
		return
	}
	select {
	case s.terminals <- struct{}{}:
		defer func() { <-s.terminals }()
	default:
		http.Error(w, "busy", 429)
		return
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: []string{"*"}})
	if err != nil {
		return
	}
	defer conn.CloseNow()
	ctx, cancel := context.WithTimeout(r.Context(), time.Hour)
	defer cancel()
	handshake, stop := context.WithTimeout(ctx, 10*time.Second)
	_, password, err := conn.Read(handshake)
	stop()
	if err != nil {
		return
	}
	admin, err := s.store.Admin(ctx)
	if err != nil {
		return
	}
	if len(password) > 1024 || !s.passwordMatches(admin.PasswordHash, string(password)) {
		conn.Close(4001, "invalid password")
		return
	}
	s.logins.Reset(key)
	if valid, err := s.store.SessionValid(ctx, token, time.Now()); err != nil || !valid {
		return
	}
	target := r.PathValue("target")
	var cmd *exec.Cmd
	if target == "localhost" {
		cmd = exec.CommandContext(ctx, "/bin/sh", "-i")
		cmd.Dir, _ = os.UserHomeDir()
	} else {
		list, err := terminalTargets(ctx)
		if err != nil || !slices.ContainsFunc(list, func(t terminalTarget) bool { return t.ID == target }) {
			return
		}
		cmd = exec.CommandContext(ctx, "docker", "exec", "-it", "-e", "TERM=xterm-256color", target, "/bin/sh")
	}
	cmd.Env = append(slices.DeleteFunc(os.Environ(), func(v string) bool { return strings.HasPrefix(v, "SURN_") || strings.HasPrefix(v, "TERM=") }), "TERM=xterm-256color")
	file, err := pty.StartWithSize(cmd, &pty.Winsize{Rows: 24, Cols: 80})
	if err != nil {
		return
	}
	defer func() { cancel(); file.Close(); cmd.Wait() }()
	if conn.Write(ctx, websocket.MessageText, []byte("ready")) != nil {
		return
	}
	go func() {
		defer cancel()
		buf := make([]byte, 8192)
		for {
			n, err := file.Read(buf)
			if n > 0 && conn.Write(ctx, websocket.MessageBinary, buf[:n]) != nil {
				return
			}
			if err != nil {
				return
			}
		}
	}()
	go func() {
		tick := time.NewTicker(5 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-tick.C:
				if valid, err := s.store.SessionValid(ctx, token, now); err != nil || !valid {
					cancel()
					return
				}
			}
		}
	}()
	for {
		kind, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		if kind == websocket.MessageBinary {
			if _, err := file.Write(data); err != nil {
				return
			}
		} else {
			var size pty.Winsize
			if json.Unmarshal(data, &size) != nil || size.Rows < 1 || size.Rows > 500 || size.Cols < 1 || size.Cols > 1000 {
				return
			}
			if pty.Setsize(file, &size) != nil {
				return
			}
		}
	}
}
