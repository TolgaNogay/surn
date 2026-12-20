package auth

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSetupCode(t *testing.T) {
	dir := t.TempDir()
	if SetupCodeMatches(dir, "") {
		t.Error("empty code matches a missing file")
	}
	code, err := LoadOrCreateSetupCode(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(code) != 43 {
		t.Errorf("code has %d characters, want 43", len(code))
	}
	again, err := LoadOrCreateSetupCode(dir)
	if err != nil || again != code {
		t.Errorf("second call = %q, %v, want the same code", again, err)
	}
	info, err := os.Stat(filepath.Join(dir, "setup-code"))
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("stat = %v, %v, want mode 600", info, err)
	}
	if !SetupCodeMatches(dir, code) {
		t.Error("right code rejected")
	}
	if SetupCodeMatches(dir, "wrong") || SetupCodeMatches(dir, "") {
		t.Error("wrong code accepted")
	}
	for range 2 { // deleting twice is fine
		if err := DeleteSetupCode(dir); err != nil {
			t.Fatal(err)
		}
	}
	if SetupCodeMatches(dir, code) {
		t.Error("deleted code accepted")
	}
}

func TestEmptySetupCodeFileIsReplaced(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "setup-code"), nil, 0o600)
	if SetupCodeMatches(dir, "") {
		t.Error("empty code matches an empty file")
	}
	if code, err := LoadOrCreateSetupCode(dir); err != nil || code == "" {
		t.Errorf("got %q, %v", code, err)
	}
}
