package server

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"maps"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"surn/internal/auth"
	"surn/internal/deployer"
	"surn/internal/deployer/deploytest"
	"surn/internal/store"
)

const password = "Istanbul2026!"

type client struct {
	t    *testing.T
	http *http.Client
	url  string
	dir  string
	st   *store.Store
	code string

	docker  *deploytest.Docker // a stand-in
	deploys *deployer.Deployer
}

func newClient(t *testing.T) *client {
	t.Helper()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	code, err := auth.LoadOrCreateSetupCode(dir)
	if err != nil {
		t.Fatal(err)
	}
	jar, _ := cookiejar.New(nil)
	c := &client{t: t, http: &http.Client{Jar: jar}, dir: dir, st: st, code: code, docker: &deploytest.Docker{}}
	timing := deployer.Timing{BuildLimit: time.Minute, Health: time.Second, Interval: time.Millisecond, Drain: time.Millisecond}
	c.deploys = deployer.New(st, c.docker, c.docker, dir, timing)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { c.deploys.Run(ctx); close(done) }()
	t.Cleanup(func() { cancel(); <-done })
	c.serve(newServer(st, c.deploys, dir, 10*time.Second))
	return c
}

// serve points the client at s.
func (c *client) serve(s *server) {
	srv := httptest.NewServer(s.handler(fstest.MapFS{}))
	c.t.Cleanup(srv.Close)
	c.url = srv.URL
}

type reply struct {
	status  int
	header  http.Header
	raw     string
	body    map[string]any
	cookies []*http.Cookie
}

func (c *client) do(method, path, body string, header map[string]string) reply {
	c.t.Helper()
	req, err := http.NewRequest(method, c.url+path, strings.NewReader(body))
	if err != nil {
		c.t.Fatal(err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range header {
		req.Header.Set(k, v)
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(res.Body)
	r := reply{status: res.StatusCode, header: res.Header, raw: string(raw), cookies: res.Cookies()}
	json.Unmarshal(raw, &r.body)
	return r
}

func (c *client) post(path string, v any) reply {
	c.t.Helper()
	data, _ := json.Marshal(v)
	return c.do("POST", path, string(data), nil)
}

func (c *client) form(change map[string]string) map[string]string {
	f := map[string]string{
		"code": c.code, "fullName": "Ada Lovelace", "username": "ada", "email": "ada@example.com",
		"password": password, "passwordConfirm": password,
	}
	maps.Copy(f, change)
	return f
}

func (c *client) register() reply {
	c.t.Helper()
	r := c.post("/api/register", c.form(nil))
	if r.status != 201 {
		c.t.Fatalf("register: %d %s", r.status, r.raw)
	}
	return r
}

func (c *client) wantStatus(r reply, want int) {
	c.t.Helper()
	if r.status != want {
		c.t.Errorf("status = %d, want %d, body %s", r.status, want, r.raw)
	}
}

func (c *client) wantSetupNeeded(want bool) {
	c.t.Helper()
	if r := c.do("GET", "/api/setup", "", nil); r.body["needed"] != want {
		c.t.Errorf("setup = %s, want needed=%v", r.raw, want)
	}
}

func TestRegisterThenMe(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.wantSetupNeeded(true)
	c.wantStatus(c.do("GET", "/api/me", "", nil), 401)
	r := c.register()
	if len(r.cookies) != 1 {
		t.Fatalf("cookies = %v", r.cookies)
	}
	k := r.cookies[0]
	if k.Name != "surn_session" || !k.HttpOnly || k.SameSite != http.SameSiteLaxMode || k.Path != "/" || k.MaxAge != 30*24*3600 {
		t.Errorf("cookie = %+v", k)
	}
	me := c.do("GET", "/api/me", "", nil)
	c.wantStatus(me, 200)
	want := map[string]any{"fullName": "Ada Lovelace", "username": "ada", "email": "ada@example.com", "avatar": ""}
	if !maps.Equal(me.body, want) {
		t.Errorf("me = %s", me.raw)
	}
}

func TestRegisterClosesAfterFirst(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	c.wantStatus(c.post("/api/register", c.form(map[string]string{"username": "eve", "email": "eve@example.com"})), 409)
	c.wantSetupNeeded(false)
	if _, err := os.Stat(filepath.Join(c.dir, "setup-code")); !os.IsNotExist(err) {
		t.Errorf("setup code file still there: %v", err)
	}
}

func TestRegisterWrongCode(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	for _, code := range []string{"", "wrong"} {
		c.wantStatus(c.post("/api/register", c.form(map[string]string{"code": code})), 403)
	}
	c.wantSetupNeeded(true)
}

func TestRegisterFieldErrors(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	r := c.post("/api/register", c.form(map[string]string{"username": "x", "password": "short", "passwordConfirm": "short"}))
	c.wantStatus(r, 422)
	fields, _ := r.body["fields"].(map[string]any)
	if len(fields) != 2 || fields["username"] == nil || fields["password"] == nil || r.body["error"] == "" {
		t.Errorf("body = %s", r.raw)
	}
	c.wantSetupNeeded(true)
}

func login(name, pass string) map[string]string {
	return map[string]string{"login": name, "password": pass}
}

func TestLoginByUsernameAndEmail(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	for _, name := range []string{"ada", "ADA", " ada@Example.com "} {
		c.http.Jar, _ = cookiejar.New(nil)
		c.wantStatus(c.post("/api/login", login(name, password)), 200)
		c.wantStatus(c.do("GET", "/api/me", "", nil), 200)
	}
}

func TestLoginSameErrorForUnknown(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	wrong := c.post("/api/login", login("ada", "nope"))
	unknown := c.post("/api/login", login("eve", "nope"))
	c.wantStatus(wrong, 401)
	if wrong.status != unknown.status || wrong.raw != unknown.raw {
		t.Errorf("wrong password: %d %s, unknown user: %d %s", wrong.status, wrong.raw, unknown.status, unknown.raw)
	}
	if wrong.body["error"] != "login_wrong" {
		t.Errorf("error = %v", wrong.body["error"])
	}
}

func TestLoginRateLimit(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	for range 10 {
		c.wantStatus(c.post("/api/login", login("ada", "nope")), 401)
	}
	r := c.post("/api/login", login("ada", password))
	c.wantStatus(r, 429)
	if r.header.Get("Retry-After") == "" {
		t.Error("no Retry-After")
	}
	if r.body["error"] != "too_many_attempts" || r.body["minutes"] != 15.0 {
		t.Errorf("body = %s, want it to say how long to wait", r.raw)
	}
}

func TestSuccessfulLoginClearsFailures(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	for range 2 { // 12 failures in total, more than the limit of 10
		for range 6 {
			c.wantStatus(c.post("/api/login", login("ada", "nope")), 401)
		}
		c.wantStatus(c.post("/api/login", login("ada", password)), 200)
	}
}

func TestClientKey(t *testing.T) {
	t.Parallel()
	for addr, want := range map[string]string{
		"192.0.2.7:1234":            "192.0.2.7",
		"[::ffff:192.0.2.7]:1234":   "192.0.2.7",
		"[2001:db8:1:2:3:4:5:6]:99": "2001:db8:1:2::/64",
	} {
		if got := clientKey(addr); got != want {
			t.Errorf("clientKey(%q) = %q, want %q", addr, got, want)
		}
	}
}

func TestLogoutInvalidatesSession(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	cookie := c.register().cookies[0]
	r := c.do("POST", "/api/logout", "", nil)
	c.wantStatus(r, 204)
	if len(r.cookies) != 1 || r.cookies[0].MaxAge >= 0 {
		t.Errorf("cookie not cleared: %v", r.cookies)
	}
	old := map[string]string{"Cookie": cookie.Name + "=" + cookie.Value}
	c.wantStatus(c.do("GET", "/api/me", "", old), 401)
}

func TestSessionTokenIsStoredHashed(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	cookie := c.register().cookies[0]
	valid, err := c.st.SessionValid(context.Background(), []byte(cookie.Value), timeZero)
	if err != nil || valid {
		t.Errorf("raw token found in the database: %v, %v", valid, err)
	}
}

func TestCrossOriginPostRejected(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	evil := map[string]string{"Origin": "http://evil.example"}
	r := c.do("POST", "/api/logout", "", evil)
	c.wantStatus(r, 403)
	if r.body["error"] == nil {
		t.Errorf("not a JSON error: %s", r.raw)
	}
	c.wantStatus(c.do("GET", "/api/me", "", nil), 200)
	c.wantStatus(c.do("POST", "/api/logout", "", map[string]string{"Origin": c.url}), 204)
}

func TestRequiresJSON(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	form := map[string]string{"Content-Type": "application/x-www-form-urlencoded"}
	c.wantStatus(c.do("POST", "/api/login", "login=ada", form), 415)
	c.wantStatus(c.do("POST", "/api/login", "{", nil), 400)
	c.wantStatus(c.do("POST", "/api/login", `{"login":"`+strings.Repeat("a", 70<<10)+`"}`, nil), 400)
}

// A client that sends its body forever slowly must not hold a connection open.
func TestSlowBodyIsCutOff(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	srv := httptest.NewServer(newServer(c.st, c.deploys, c.dir, 100*time.Millisecond).handler(fstest.MapFS{}))
	defer srv.Close()
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprint(conn, "POST /api/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{")
	conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	res, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatalf("no answer to a stalled body: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != 400 {
		t.Errorf("status = %d, want 400", res.StatusCode)
	}
}

// Not parallel: it captures the process-wide logger.
func TestLoginsAreLoggedWithoutSecrets(t *testing.T) {
	var out bytes.Buffer
	log.SetOutput(&out)
	defer log.SetOutput(os.Stderr)
	c := newClient(t)
	c.register()
	c.post("/api/login", login("typed-my-password-here", "wrong-secret"))
	c.post("/api/login", login("ada", password))
	got := out.String()
	if !strings.Contains(got, "login failed from 127.0.0.1") || !strings.Contains(got, "login succeeded from 127.0.0.1") {
		t.Errorf("log = %q", got)
	}
	for _, secret := range []string{"typed-my-password-here", "wrong-secret", password, c.code} {
		if strings.Contains(got, secret) {
			t.Errorf("log contains %q", secret)
		}
	}
}
