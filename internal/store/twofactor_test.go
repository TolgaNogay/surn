package store

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestUpgradeFromVersion1KeepsAccount(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "surn.db")
	first, err := os.ReadFile("schema/1.sql")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{string(first), "PRAGMA user_version = 1",
		"INSERT INTO admin VALUES (1, 'Ada Lovelace', 'ada', 'ada@example.com', 'hash-1', 1)",
		"INSERT INTO session VALUES (CAST('one' AS BLOB), 4000000000)"} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()

	for range 2 { // the second time there is nothing left to do
		s, err := Open(path)
		if err != nil {
			t.Fatal(err)
		}
		if a, err := s.Admin(ctx); err != nil || a.Username != "ada" || a.PasswordHash != "hash-1" {
			t.Errorf("admin = %+v, %v", a, err)
		}
		wantSession(t, s, "one", time.Now(), true)
		if tf, err := s.TwoFactor(ctx); err != nil || tf.Secret != nil || tf.RecoveryCodes != 0 {
			t.Errorf("two factor = %+v, %v, want off", tf, err)
		}
		s.Close()
	}
}

func enable(t *testing.T, s *Store) {
	t.Helper()
	err := s.EnableTwoFactor(context.Background(), []byte("sealed"), 100, [][]byte{[]byte("r1"), []byte("r2")}, []byte("mine"))
	if err != nil {
		t.Fatal(err)
	}
}

func TestEnableTwoFactor(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	if err := s.EnableTwoFactor(ctx, []byte("x"), 1, nil, nil); !errors.Is(err, ErrTwoFactorOn) {
		t.Errorf("without admin: %v", err)
	}
	mustCreate(t, s)
	now := time.Now()
	for _, token := range []string{"mine", "other"} {
		if err := s.CreateSession(ctx, []byte(token), now.Add(time.Hour)); err != nil {
			t.Fatal(err)
		}
	}
	enable(t, s)
	wantSession(t, s, "mine", now, true)
	wantSession(t, s, "other", now, false)
	if err := s.EnableTwoFactor(ctx, []byte("new"), 1, [][]byte{[]byte("r3")}, nil); !errors.Is(err, ErrTwoFactorOn) {
		t.Errorf("second enable: %v, want ErrTwoFactorOn", err)
	}
	wantSession(t, s, "mine", now, true)
	if tf, err := s.TwoFactor(ctx); err != nil || string(tf.Secret) != "sealed" || tf.RecoveryCodes != 2 {
		t.Errorf("two factor = %+v, %v", tf, err)
	}
}

func TestCodesWorkOnce(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	mustCreate(t, s)
	if ok, err := s.UseTOTPStep(ctx, 500); ok || err != nil {
		t.Errorf("step while off = %v, %v", ok, err)
	}
	enable(t, s)
	for _, c := range []struct {
		step int64
		want bool
	}{{100, false}, {99, false}, {101, true}, {101, false}, {103, true}, {102, false}} {
		if ok, err := s.UseTOTPStep(ctx, c.step); ok != c.want || err != nil {
			t.Errorf("step %d = %v, %v, want %v", c.step, ok, err, c.want)
		}
	}
	for i, want := range []bool{true, false} {
		if ok, err := s.UseRecoveryCode(ctx, []byte("r1")); ok != want || err != nil {
			t.Errorf("use %d of r1 = %v, %v, want %v", i+1, ok, err, want)
		}
	}
	if tf, _ := s.TwoFactor(ctx); tf.RecoveryCodes != 1 {
		t.Errorf("%d codes left, want 1", tf.RecoveryCodes)
	}
}

func TestDisableTwoFactor(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	mustCreate(t, s)
	enable(t, s)
	if err := s.DisableTwoFactor(ctx); err != nil {
		t.Fatal(err)
	}
	if tf, err := s.TwoFactor(ctx); err != nil || tf.Secret != nil || tf.RecoveryCodes != 0 {
		t.Errorf("two factor = %+v, %v, want off", tf, err)
	}
	if ok, _ := s.UseRecoveryCode(ctx, []byte("r2")); ok {
		t.Error("recovery code still works")
	}
	enable(t, s) // can be turned on again
}
