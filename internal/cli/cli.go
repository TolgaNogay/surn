// Package cli implements the surn commands.
package cli

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"golang.org/x/term"

	"surn/internal/auth"
	"surn/internal/panel"
	"surn/internal/server"
	"surn/internal/store"
)

const usage = `Kullanım: surn <komut>

  serve            Paneli başlatır
  setup-link       İlk kayıt için gereken linki gösterir
  reset-password   Admin şifresini değiştirir ve açık oturumları kapatır
  disable-2fa      İki adımlı doğrulamayı kapatır (telefon ve yedek kodlar kaybolduysa)

Ayarlar (ortam değişkeni):
  SURN_ADDR      Dinlenecek adres (varsayılan 127.0.0.1:8000)
  SURN_DATA_DIR  Veri klasörü
  SURN_URL       Linklerde gösterilecek panel adresi
`

type app struct {
	addr, dataDir string
	url           string // how the panel is reached, when that differs from addr
	stdin         io.Reader
	stdout        io.Writer
}

// Run executes one command and returns the process exit code:
// 0 for success, 1 for a failure and 2 for wrong usage.
func Run(ctx context.Context, args []string, env func(string) string, stdin io.Reader, stdout, stderr io.Writer) int {
	a := &app{addr: env("SURN_ADDR"), dataDir: env("SURN_DATA_DIR"), url: strings.TrimRight(env("SURN_URL"), "/"), stdin: stdin, stdout: stdout}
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
		fmt.Fprintln(stderr, "Hata:", err)
		return 1
	}
	return 0
}

// noAdmin names the directory, since looking in the wrong one is the likely cause.
func (a *app) noAdmin() error {
	return fmt.Errorf("%s klasöründe admin hesabı yok. Panel başka bir veri klasörüyle çalışıyorsa aynı SURN_DATA_DIR ile dene. "+
		"Henüz kayıt olmadıysan `surn setup-link` çalıştır", a.dataDir)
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
		return fmt.Errorf("veri klasörü açılamadı: %w", err)
	}
	st, err := store.Open(db)
	if err != nil {
		return fmt.Errorf("veritabanı açılamadı: %w", err)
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
	has, err := st.HasAdmin(ctx)
	if err != nil {
		return err
	}
	listener, err := net.Listen("tcp", a.addr)
	if err != nil {
		return fmt.Errorf("%s adresi dinlenemiyor, başka bir program kullanıyor olabilir: %w", a.addr, err)
	}
	srv := &http.Server{
		Handler:           server.New(st, a.dataDir, panel.FS()),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
		MaxHeaderBytes:    64 << 10,
	}
	url := a.panelURL(listener.Addr().String())
	if !has {
		link, err := a.registerLink(url)
		if err != nil {
			listener.Close()
			return err
		}
		fmt.Fprintf(a.stdout, "Admin hesabını oluşturmak için bu linki aç:\n\n  %s\n\n", link)
	}
	if isPublic(listener.Addr().String()) {
		fmt.Fprint(a.stdout, "DİKKAT: Panel ağdan erişilebilir ve bağlantı şifresiz (HTTP). İnternete bu haliyle açma.\n\n")
	}
	fmt.Fprintf(a.stdout, "Panel: %s\n", url)

	failed := make(chan error, 1)
	go func() { failed <- srv.Serve(listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// Give open requests a moment, then close whatever is left.
	stopCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if err := srv.Shutdown(stopCtx); err != nil {
		return srv.Close()
	}
	return nil
}

func (a *app) setupLink(ctx context.Context, st *store.Store) error {
	has, err := st.HasAdmin(ctx)
	if err != nil {
		return err
	}
	if has {
		return errors.New("Kayıt kapalı, admin hesabı zaten var. Şifreni unuttuysan `surn reset-password` çalıştır.")
	}
	link, err := a.registerLink(a.panelURL(a.addr))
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

func (a *app) resetPassword(ctx context.Context, st *store.Store) error {
	admin, err := st.Admin(ctx)
	if errors.Is(err, store.ErrNotFound) {
		return a.noAdmin()
	}
	if err != nil {
		return err
	}
	fmt.Fprintf(a.stdout, "%s için yeni şifre belirle. En az 12 karakter; büyük harf, küçük harf, rakam ve özel işaret içermeli.\n", admin.Username)
	ask := a.passwordReader(ctx)
	password, err := ask("Yeni şifre: ")
	if err != nil {
		return err
	}
	confirm, err := ask("Yeni şifre tekrar: ")
	if err != nil {
		return err
	}
	fields := auth.CheckPassword(password, confirm)
	for _, name := range []string{"password", "passwordConfirm"} {
		if fields[name] != "" {
			return errors.New(fields[name])
		}
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	if err := st.SetPassword(ctx, hash); err != nil {
		return err
	}
	fmt.Fprintln(a.stdout, "Şifre değişti, açık oturumlar kapatıldı.")
	if tf, err := st.TwoFactor(ctx); err != nil {
		return err
	} else if tf.Secret != nil {
		fmt.Fprintln(a.stdout, "Girişte doğrulama kodu da istenecek. Telefonun ve yedek kodların yoksa `surn disable-2fa` çalıştır.")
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
		fmt.Fprintln(a.stdout, "İki adımlı doğrulama zaten kapalı.")
		return nil
	}
	if err := st.DisableTwoFactor(ctx); err != nil {
		return err
	}
	fmt.Fprintln(a.stdout, "İki adımlı doğrulama kapatıldı. Artık sadece şifrenle girebilirsin, panelden tekrar açmayı unutma.")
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
			return "", errors.New("şifre okunamadı")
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
		return "", errors.New("vazgeçildi, şifre değişmedi")
	}
}

// isPublic reports whether other machines can reach addr.
func isPublic(addr string) bool {
	ap, err := netip.ParseAddrPort(addr)
	return err != nil || !ap.Addr().IsLoopback()
}

func (a *app) panelURL(addr string) string {
	if a.url != "" {
		return a.url
	}
	return panelURL(addr)
}

// panelURL turns a listen address into one that opens in a browser on this machine.
func panelURL(addr string) string {
	host, port, err := net.SplitHostPort(addr)
	if err != nil {
		return "http://" + addr
	}
	ip, err := netip.ParseAddr(host)
	if host == "" || err == nil && (ip.IsLoopback() || ip.IsUnspecified()) {
		host = "localhost"
	}
	return "http://" + net.JoinHostPort(host, port)
}
