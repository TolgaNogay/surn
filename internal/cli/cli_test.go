package cli

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"surn/internal/auth"
)

const oldPassword, newPassword = "Istanbul2026!", "Yepyeni-Sifre-7"

var linkPattern = regexp.MustCompile(`http://localhost:\d+/register\?code=[\w-]{43}`)

// output is a buffer that one goroutine may write while another reads.
type output struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (o *output) Write(p []byte) (int, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.buf.Write(p)
}

func (o *output) String() string {
	o.mu.Lock()
	defer o.mu.Unlock()
	return o.buf.String()
}

func envFor(dir, addr string) func(string) string {
	return func(key string) string {
		return map[string]string{"SURN_DATA_DIR": dir, "SURN_ADDR": addr}[key]
	}
}

func run(dir, stdin string, args ...string) (code int, out string) {
	var o output
	code = Run(context.Background(), args, envFor(dir, ""), strings.NewReader(stdin), &o, &o)
	return code, o.String()
}

// serve starts the server on a free port and returns its URL and output.
// stop cancels it and returns the exit code.
func serve(t *testing.T, dir string) (url string, out *output, stop func() int) {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	out = &output{}
	done := make(chan int, 1)
	go func() {
		done <- Run(ctx, []string{"serve"}, envFor(dir, "127.0.0.1:0"), strings.NewReader(""), out, out)
	}()
	t.Cleanup(cancel)
	panel := regexp.MustCompile(`Panel: (http://localhost:\d+)\n`)
	for deadline := time.Now().Add(15 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		if m := panel.FindStringSubmatch(out.String()); m != nil {
			url = m[1]
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("server did not start: %s", out)
		}
	}
	return url, out, func() int {
		cancel()
		select {
		case code := <-done:
			return code
		case <-time.After(15 * time.Second):
			t.Fatal("server did not stop within 5s")
			return -1
		}
	}
}

func post(t *testing.T, c *http.Client, url, body string) int {
	t.Helper()
	res, err := c.Post(url, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res.StatusCode
}

func newHTTPClient() *http.Client {
	jar, _ := cookiejar.New(nil)
	return &http.Client{Jar: jar}
}

func register(t *testing.T, c *http.Client, url, dir string) {
	t.Helper()
	_, link := run(dir, "", "setup-link")
	_, code, _ := strings.Cut(strings.TrimSpace(link), "code=")
	body := fmt.Sprintf(`{"code":%q,"fullName":"Ada","username":"ada","email":"ada@example.com","password":%q,"passwordConfirm":%q}`,
		code, oldPassword, oldPassword)
	if status := post(t, c, url+"/api/register", body); status != 201 {
		t.Fatalf("register = %d, link %q", status, link)
	}
}

func TestServePrintsSetupLinkOnlyWithoutAdmin(t *testing.T) {
	t.Parallel()
	dir := t.TempDir() + "/data" // serve creates it
	url, out, stop := serve(t, dir)
	if link := linkPattern.FindString(out.String()); !strings.HasPrefix(link, url+"/register") {
		t.Errorf("no setup link for %s in %q", url, out)
	}
	register(t, newHTTPClient(), url, dir)
	stop()
	_, out, stop = serve(t, dir)
	defer stop()
	if strings.Contains(out.String(), "code=") {
		t.Errorf("setup link printed after registration: %q", out)
	}
}

func TestServeShutsDownOnCancel(t *testing.T) {
	t.Parallel()
	_, _, stop := serve(t, t.TempDir())
	if code := stop(); code != 0 {
		t.Errorf("exit code = %d, want 0", code)
	}
}

func TestServePortInUse(t *testing.T) {
	t.Parallel()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	var out output
	code := Run(context.Background(), []string{"serve"}, envFor(t.TempDir(), l.Addr().String()), nil, &out, &out)
	if code != 1 || !strings.Contains(out.String(), l.Addr().String()) {
		t.Errorf("code %d, output %q", code, &out)
	}
}

func TestSetupLink(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	code, first := run(dir, "", "setup-link")
	if code != 0 || !strings.HasPrefix(first, "http://localhost:8000/register?code=") {
		t.Fatalf("code %d, output %q", code, first)
	}
	if _, again := run(dir, "", "setup-link"); again != first {
		t.Errorf("link changed from %q to %q", first, again)
	}
}

func TestSetupLinkAfterRegistration(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	url, _, stop := serve(t, dir)
	defer stop()
	register(t, newHTTPClient(), url, dir)
	if code, out := run(dir, "", "setup-link"); code != 1 || !strings.Contains(out, "registration is closed") {
		t.Errorf("code %d, output %q", code, out)
	}
}

func TestResetPassword(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if code, out := run(dir, newPassword+"\n"+newPassword+"\n", "reset-password"); code != 1 || !strings.Contains(out, "setup-link") {
		t.Errorf("without admin: code %d, output %q", code, out)
	}
	url, _, stop := serve(t, dir)
	defer stop()
	c := newHTTPClient()
	register(t, c, url, dir)

	for stdin, want := range map[string]string{
		"zayif\nzayif\n":                         "at least 12 characters",
		newPassword + "\n" + newPassword + "x\n": "not the same",
		"":                                       "cannot read the password",
	} {
		if code, out := run(dir, stdin, "reset-password"); code != 1 || strings.Contains(out, newPassword) || !strings.Contains(out, want) {
			t.Errorf("%q: code %d, output %q", stdin, code, out)
		}
	}
	login := func(password string) int {
		return post(t, newHTTPClient(), url+"/api/login", fmt.Sprintf(`{"login":"ada","password":%q}`, password))
	}
	if status := login(oldPassword); status != 200 {
		t.Fatalf("old password after rejected resets = %d", status)
	}

	if code, out := run(dir, newPassword+"\r\n"+newPassword+"\r\n", "reset-password"); code != 0 {
		t.Fatalf("code %d, output %q", code, out)
	}
	if status := login(oldPassword); status != 401 {
		t.Errorf("old password = %d, want 401", status)
	}
	if status := login(newPassword); status != 200 {
		t.Errorf("new password = %d, want 200", status)
	}
	res, err := c.Get(url + "/api/me")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != 401 {
		t.Errorf("old session = %d, want 401", res.StatusCode)
	}
}

func TestUnknownCommand(t *testing.T) {
	t.Parallel()
	for _, args := range [][]string{nil, {"nope"}, {"serve", "extra"}} {
		if code, out := run(t.TempDir(), "", args...); code != 2 || !strings.Contains(out, "reset-password") {
			t.Errorf("%v: code %d, output %q", args, code, out)
		}
	}
}

func TestPanelURL(t *testing.T) {
	t.Parallel()
	for addr, want := range map[string]string{
		"127.0.0.1:8000": "http://localhost:8000",
		":8000":          "http://localhost:8000",
		"0.0.0.0:80":     "http://localhost:80",
		"[::]:8000":      "http://localhost:8000",
		"192.0.2.7:8000": "http://192.0.2.7:8000",
	} {
		if got := panelURL(addr); got != want {
			t.Errorf("panelURL(%q) = %q, want %q", addr, got, want)
		}
	}
}

func TestResetPasswordInWrongDirectory(t *testing.T) {
	t.Parallel()
	dir := t.TempDir() + "/wrong"
	code, out := run(dir, "", "reset-password")
	if code != 1 || !strings.Contains(out, dir) || !strings.Contains(out, "SURN_DATA_DIR") {
		t.Errorf("code %d, output %q", code, out)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Errorf("the wrong directory was created: %v", err)
	}
}

func TestWarnsWhenReachableWithoutHTTPS(t *testing.T) {
	t.Parallel()
	for addr, want := range map[string]bool{
		"127.0.0.1:8000": false, "[::1]:8000": false, "[::]:8000": true, "192.0.2.7:8000": true,
	} {
		if got := isPublic(addr); got != want {
			t.Errorf("isPublic(%q) = %v, want %v", addr, got, want)
		}
	}
}

func TestLinksUseConfiguredURL(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	env := func(key string) string {
		return map[string]string{"SURN_DATA_DIR": dir, "SURN_URL": "https://panel.example.com/"}[key]
	}
	var out output
	code := Run(context.Background(), []string{"setup-link"}, env, strings.NewReader(""), &out, &out)
	if code != 0 || !strings.HasPrefix(out.String(), "https://panel.example.com/register?code=") {
		t.Errorf("code %d, output %q", code, &out)
	}
}

func TestDisableTwoFactor(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if code, out := run(dir, "", "disable-2fa"); code != 1 || !strings.Contains(out, "setup-link") {
		t.Errorf("without admin: code %d, output %q", code, out)
	}
	url, _, stop := serve(t, dir)
	defer stop()
	c := newHTTPClient()
	register(t, c, url, dir)
	if code, out := run(dir, "", "disable-2fa"); code != 0 || !strings.Contains(out, "already off") {
		t.Errorf("while off: code %d, output %q", code, out)
	}

	secret := auth.NewTOTPSecret()
	raw, err := auth.DecodeTOTPSecret(secret)
	if err != nil {
		t.Fatal(err)
	}
	enable := fmt.Sprintf(`{"secret":%q,"password":%q,"code":%q}`, secret, oldPassword, auth.TOTPCode(raw, time.Now().Unix()/30))
	if status := post(t, c, url+"/api/2fa/enable", enable); status != 200 {
		t.Fatalf("enable = %d", status)
	}
	login := func(password string) int {
		return post(t, newHTTPClient(), url+"/api/login", fmt.Sprintf(`{"login":"ada","password":%q}`, password))
	}
	if status := login(oldPassword); status != 401 {
		t.Errorf("login without code = %d, want 401", status)
	}
	// A new password alone must not switch the second step off, but should say how to.
	if code, out := run(dir, newPassword+"\n"+newPassword+"\n", "reset-password"); code != 0 || !strings.Contains(out, "surn disable-2fa") {
		t.Errorf("reset-password: code %d, output %q", code, out)
	}
	if status := login(newPassword); status != 401 {
		t.Errorf("login after reset = %d, want 401", status)
	}
	if code, out := run(dir, "", "disable-2fa"); code != 0 || !strings.Contains(out, "is off") {
		t.Errorf("code %d, output %q", code, out)
	}
	if status := login(newPassword); status != 200 {
		t.Errorf("login after disable = %d, want 200", status)
	}
}

func TestOnlyOnePanelPerDataDirectory(t *testing.T) {
	before := lockWait
	lockWait = 50 * time.Millisecond
	t.Cleanup(func() { lockWait = before })
	dir := t.TempDir()
	_, _, stop := serve(t, dir)
	var o output
	if code := Run(context.Background(), []string{"serve"}, envFor(dir, "127.0.0.1:0"), strings.NewReader(""), &o, &o); code != 1 || !strings.Contains(o.String(), "another panel already runs") {
		t.Errorf("second panel = %d %s", code, o.String())
	}
	stop()
	_, _, stop = serve(t, dir)
	stop()
}

func TestServeRejectsWrongPorts(t *testing.T) {
	for _, port := range []string{"0", "abc", "70000", "-1"} {
		var o output
		env := func(key string) string {
			return map[string]string{"SURN_DATA_DIR": t.TempDir(), "SURN_ADDR": "127.0.0.1:0", "SURN_HTTP_PORT": port}[key]
		}
		if code := Run(context.Background(), []string{"serve"}, env, strings.NewReader(""), &o, &o); code != 1 || !strings.Contains(o.String(), "SURN_HTTP_PORT") {
			t.Errorf("port %q = %d %s", port, code, o.String())
		}
	}
}

func TestServeValidatesTrustedProxiesAndTLS(t *testing.T) {
	t.Parallel()
	var o output
	badProxyEnv := func(key string) string {
		return map[string]string{"SURN_DATA_DIR": t.TempDir(), "SURN_ADDR": "127.0.0.1:0", "SURN_TRUSTED_PROXIES": "bad-cidr"}[key]
	}
	if code := Run(context.Background(), []string{"serve"}, badProxyEnv, strings.NewReader(""), &o, &o); code != 1 || !strings.Contains(o.String(), "SURN_TRUSTED_PROXIES") {
		t.Errorf("bad proxy = %d %s", code, o.String())
	}

	o = output{}
	halfTLSEnv := func(key string) string {
		return map[string]string{"SURN_DATA_DIR": t.TempDir(), "SURN_ADDR": "127.0.0.1:0", "SURN_TLS_CERT": "/tmp/cert.pem"}[key]
	}
	if code := Run(context.Background(), []string{"serve"}, halfTLSEnv, strings.NewReader(""), &o, &o); code != 1 || !strings.Contains(o.String(), "SURN_TLS_CERT") {
		t.Errorf("half TLS = %d %s", code, o.String())
	}
}

func TestServeDirectTLS(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := x509.Certificate{
		SerialNumber: big.NewInt(1),
		DNSNames:     []string{"localhost"},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	keyDER, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	certPath := filepath.Join(dir, "cert.pem")
	keyPath := filepath.Join(dir, "key.pem")
	_ = os.WriteFile(certPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), 0o600)
	_ = os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER}), 0o600)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	var out output
	done := make(chan int, 1)
	env := func(name string) string {
		return map[string]string{
			"SURN_DATA_DIR": dir,
			"SURN_ADDR":     "127.0.0.1:0",
			"SURN_TLS_CERT": certPath,
			"SURN_TLS_KEY":  keyPath,
		}[name]
	}
	go func() { done <- Run(ctx, []string{"serve"}, env, strings.NewReader(""), &out, &out) }()

	panelRe := regexp.MustCompile(`Panel: (https://localhost:\d+)\n`)
	var addr string
	for deadline := time.Now().Add(15 * time.Second); ; time.Sleep(5 * time.Millisecond) {
		if m := panelRe.FindStringSubmatch(out.String()); m != nil {
			addr = m[1]
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("TLS server did not start: %s", out.String())
		}
	}
	client := &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}}
	res, err := client.Get(addr + "/api/setup")
	if err != nil {
		t.Fatalf("GET TLS: %v", err)
	}
	res.Body.Close()
	if res.StatusCode != 200 || !strings.Contains(res.Header.Get("Strict-Transport-Security"), "max-age=") {
		t.Errorf("status = %d, HSTS = %q", res.StatusCode, res.Header.Get("Strict-Transport-Security"))
	}
	cancel()
	<-done
}
