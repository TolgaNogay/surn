package auth

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestSeal(t *testing.T) {
	dir := t.TempDir()
	plain := []byte("gizli değer")
	a, err := Seal(dir, "totp", plain)
	if err != nil {
		t.Fatal(err)
	}
	b, err := Seal(dir, "totp", plain)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(a, plain) || bytes.Equal(a, b) {
		t.Error("sealed value shows the plain text or repeats itself")
	}
	if got, err := Unseal(dir, "totp", a); err != nil || !bytes.Equal(got, plain) {
		t.Errorf("Unseal = %q, %v", got, err)
	}
	if _, err := Unseal(dir, "other", a); err == nil {
		t.Error("opened under another label")
	}
	a[len(a)-1] ^= 1
	if _, err := Unseal(dir, "totp", a); err == nil {
		t.Error("opened a changed value")
	}
	if _, err := Unseal(dir, "totp", []byte("x")); err == nil {
		t.Error("opened a short value")
	}
	info, err := os.Stat(filepath.Join(dir, "secret.key"))
	if err != nil || info.Mode().Perm() != 0o600 || info.Size() != 32 {
		t.Errorf("key file = %v, %v", info, err)
	}
}

// A lost key must be reported, not silently replaced by a new one.
func TestUnsealWithoutKey(t *testing.T) {
	dir := t.TempDir()
	if _, err := Unseal(dir, "totp", make([]byte, 64)); err == nil {
		t.Error("no error without a key")
	}
	path := filepath.Join(dir, "secret.key")
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Errorf("key file was created: %v", err)
	}
	os.WriteFile(path, []byte("cut off"), 0o600)
	if _, err := Seal(dir, "totp", []byte("x")); err == nil {
		t.Error("sealed with a damaged key")
	}
}
