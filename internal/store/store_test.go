package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

var ada = Admin{FullName: "Ada Lovelace", Username: "ada", Email: "ada@example.com", PasswordHash: "hash-1"}

func openTemp(t *testing.T) (*Store, string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "kloudera.db")
	s, err := Open(path)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	t.Cleanup(func() { s.Close() })
	return s, path
}

func mustCreate(t *testing.T, s *Store) {
	t.Helper()
	if err := s.CreateAdmin(context.Background(), ada); err != nil {
		t.Fatalf("CreateAdmin: %v", err)
	}
}

func TestAdminSurvivesReopen(t *testing.T) {
	ctx := context.Background()
	s, path := openTemp(t)
	if has, err := s.HasAdmin(ctx); err != nil || has {
		t.Fatalf("HasAdmin on empty store = %v, %v", has, err)
	}
	if _, err := s.Admin(ctx); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Admin on empty store: %v, want ErrNotFound", err)
	}
	mustCreate(t, s)
	s.Close()

	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if has, err := s.HasAdmin(ctx); err != nil || !has {
		t.Fatalf("HasAdmin after reopen = %v, %v", has, err)
	}
	got, err := s.Admin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if time.Since(got.CreatedAt).Abs() > time.Minute {
		t.Errorf("CreatedAt = %v, want about now", got.CreatedAt)
	}
	got.CreatedAt = time.Time{}
	if got != ada {
		t.Errorf("got %+v, want %+v", got, ada)
	}
}

func TestSecondAdminRejected(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	mustCreate(t, s)
	err := s.CreateAdmin(ctx, Admin{FullName: "Eve", Username: "eve", Email: "eve@example.com", PasswordHash: "x"})
	if !errors.Is(err, ErrAdminExists) {
		t.Fatalf("got %v, want ErrAdminExists", err)
	}
	if a, _ := s.Admin(ctx); a.Username != "ada" {
		t.Errorf("admin is now %q", a.Username)
	}
}

func TestConcurrentCreateAdmin(t *testing.T) {
	s, _ := openTemp(t)
	const n = 20
	errs := make([]error, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs[i] = s.CreateAdmin(context.Background(), ada)
		}()
	}
	wg.Wait()
	created := 0
	for _, err := range errs {
		switch {
		case err == nil:
			created++
		case !errors.Is(err, ErrAdminExists):
			t.Errorf("unexpected error: %v", err)
		}
	}
	if created != 1 {
		t.Errorf("created %d admins, want 1", created)
	}
}

func TestAdminByUsernameAndEmail(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	mustCreate(t, s)
	for _, login := range []string{"ada", "ada@example.com"} {
		if a, err := s.AdminByLogin(ctx, login); err != nil || a.Username != "ada" {
			t.Errorf("AdminByLogin(%q) = %+v, %v", login, a, err)
		}
	}
	if _, err := s.AdminByLogin(ctx, "eve"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown login: %v, want ErrNotFound", err)
	}
}

func wantSession(t *testing.T, s *Store, token string, now time.Time, want bool) {
	t.Helper()
	got, err := s.SessionValid(context.Background(), []byte(token), now)
	if err != nil || got != want {
		t.Errorf("SessionValid(%q) = %v, %v, want %v", token, got, err, want)
	}
}

func TestSessionLifecycle(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	mustCreate(t, s)
	now := time.Now()
	for _, token := range []string{"one", "two"} {
		if err := s.CreateSession(ctx, []byte(token), now.Add(30*24*time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	wantSession(t, s, "one", now, true)
	wantSession(t, s, "unknown", now, false)
	wantSession(t, s, "one", now.Add(31*24*time.Hour), false)

	if err := s.DeleteSession(ctx, []byte("one")); err != nil {
		t.Fatal(err)
	}
	wantSession(t, s, "one", now, false)
	wantSession(t, s, "two", now, true)

	if err := s.DeleteExpiredSessions(ctx, now.Add(31*24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	wantSession(t, s, "two", now, false)
}

func TestSetPasswordDropsSessions(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	if err := s.SetPassword(ctx, "x"); !errors.Is(err, ErrNotFound) {
		t.Errorf("SetPassword without admin: %v, want ErrNotFound", err)
	}
	mustCreate(t, s)
	now := time.Now()
	if err := s.CreateSession(ctx, []byte("one"), now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.SetPassword(ctx, "hash-2"); err != nil {
		t.Fatal(err)
	}
	if a, _ := s.Admin(ctx); a.PasswordHash != "hash-2" {
		t.Errorf("hash = %q", a.PasswordHash)
	}
	wantSession(t, s, "one", now, false)
}

func TestDatabaseFileMode(t *testing.T) {
	s, path := openTemp(t)
	mustCreate(t, s)
	for _, p := range []string{path, path + "-wal", path + "-shm"} {
		info, err := os.Stat(p)
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm() != 0o600 {
			t.Errorf("%s mode = %o, want 600", filepath.Base(p), info.Mode().Perm())
		}
	}
}

func TestOpenRejectsNewerSchema(t *testing.T) {
	s, path := openTemp(t)
	mustCreate(t, s)
	s.Close()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("PRAGMA user_version = 999"); err != nil {
		t.Fatal(err)
	}
	if s, err := Open(path); err == nil {
		s.Close()
		t.Fatal("Open accepted a newer schema")
	}
	var version, admins int
	db.QueryRow("PRAGMA user_version").Scan(&version)
	db.QueryRow("SELECT count(*) FROM admin").Scan(&admins)
	if version != 999 || admins != 1 {
		t.Errorf("version %d, admins %d: file was changed", version, admins)
	}
}
