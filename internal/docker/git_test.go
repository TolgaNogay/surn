package docker

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// newRepo makes a git repository with the given files and returns its address.
func newRepo(t *testing.T, files map[string]string) (url string, commit func(message string, files map[string]string)) {
	t.Helper()
	dir := t.TempDir()
	git := func(args ...string) {
		cmd := exec.Command("git", append([]string{"-C", dir, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %s", args, out)
		}
	}
	commit = func(message string, files map[string]string) {
		for name, text := range files {
			if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		git("add", "-A")
		git("commit", "-qm", message)
	}
	git("init", "-q", "-b", "main")
	commit("First", files)
	return "file://" + dir, commit
}

func TestCheckout(t *testing.T) {
	t.Parallel()
	url, commit := newRepo(t, map[string]string{"a.txt": "1"})
	commit("Second: \"quoted\"", map[string]string{"a.txt": "2"})
	d := &Docker{Prefix: "x", GitProtocols: "file"}
	dest := filepath.Join(t.TempDir(), "src")
	got, err := d.Checkout(t.Context(), url, "main", dest, io.Discard)
	if err != nil || len(got.Hash) != 40 || got.Message != `Second: "quoted"` {
		t.Errorf("%+v, %v", got, err)
	}
	if data, _ := os.ReadFile(filepath.Join(dest, "a.txt")); string(data) != "2" {
		t.Errorf("a.txt = %q", data)
	}
	if _, err := d.Checkout(t.Context(), url, "nope", dest+"2", io.Discard); !errors.Is(err, ErrNoBranch) {
		t.Errorf("missing branch: %v", err)
	}
	if _, err := d.Checkout(t.Context(), url+"-gone", "main", dest+"4", io.Discard); err == nil || errors.Is(err, ErrNoBranch) {
		t.Errorf("missing repository: %v", err)
	}
	if _, err := New("x").Checkout(t.Context(), url, "main", dest+"3", io.Discard); err == nil {
		t.Error("only https may be used outside of tests")
	}
}

func TestCheckoutWithoutBranchTakesTheDefault(t *testing.T) {
	t.Parallel()
	url, _ := newRepo(t, map[string]string{"a.txt": "1"})
	if out, err := exec.Command("git", "-C", strings.TrimPrefix(url, "file://"), "branch", "-m", "main", "master").CombinedOutput(); err != nil {
		t.Fatalf("%s", out)
	}
	d := &Docker{Prefix: "x", GitProtocols: "file"}
	if got, err := d.Checkout(t.Context(), url, "", filepath.Join(t.TempDir(), "src"), io.Discard); err != nil || got.Message != "First" {
		t.Errorf("%+v, %v", got, err)
	}
}

func TestCheckoutNeverAsksForPassword(t *testing.T) {
	t.Parallel()
	private := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("WWW-Authenticate", `Basic realm="x"`)
		w.WriteHeader(401)
	}))
	defer private.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	var log strings.Builder
	d := &Docker{Prefix: "x", GitProtocols: "http"}
	if _, err := d.Checkout(ctx, private.URL+"/a/b", "main", filepath.Join(t.TempDir(), "src"), &log); err == nil || ctx.Err() != nil {
		t.Errorf("err = %v, ctx = %v", err, ctx.Err())
	}
}

func TestBuildNeedsARealDockerfile(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if err := New("x").Build(t.Context(), dir, 1, BuildOpts{}, io.Discard); err != ErrNoDockerfile {
		t.Errorf("without one: %v", err)
	}
	os.Symlink("/etc/hosts", filepath.Join(dir, "Dockerfile"))
	if err := New("x").Build(t.Context(), dir, 1, BuildOpts{}, io.Discard); err != ErrNoDockerfile {
		t.Errorf("link out of the repository: %v", err)
	}
}

func TestCheckoutCommit(t *testing.T) {
	t.Parallel()
	url, commit := newRepo(t, map[string]string{"v.txt": "v1"})
	d := &Docker{Prefix: "x", GitProtocols: "file"}
	c1, err := d.Checkout(t.Context(), url, "main", filepath.Join(t.TempDir(), "s1"), io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	commit("Release v2", map[string]string{"v.txt": "v2"})

	dest := filepath.Join(t.TempDir(), "rollback")
	got, err := d.CheckoutCommit(t.Context(), url, c1.Hash, dest, io.Discard)
	if err != nil {
		t.Fatalf("CheckoutCommit: %v", err)
	}
	if got.Hash != c1.Hash || got.Message != "First" {
		t.Errorf("got = %+v, want %+v", got, c1)
	}
	if data, _ := os.ReadFile(filepath.Join(dest, "v.txt")); string(data) != "v1" {
		t.Errorf("v.txt = %q, want v1", data)
	}
	if _, err := d.CheckoutCommit(t.Context(), url, "not-a-sha", filepath.Join(t.TempDir(), "bad"), io.Discard); err == nil {
		t.Error("expected invalid commit rejection")
	}
}
