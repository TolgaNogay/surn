package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
)

func setupCodePath(dataDir string) string { return filepath.Join(dataDir, "setup-code") }

// LoadOrCreateSetupCode returns the code that the first registration must present.
func LoadOrCreateSetupCode(dataDir string) (string, error) {
	path := setupCodePath(dataDir)
	data, err := os.ReadFile(path)
	if err == nil && len(data) > 0 {
		return string(data), nil
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	code := base64.RawURLEncoding.EncodeToString(raw)
	return code, os.WriteFile(path, []byte(code), 0o600)
}

func SetupCodeMatches(dataDir, code string) bool {
	want, err := os.ReadFile(setupCodePath(dataDir))
	return err == nil && len(want) > 0 && subtle.ConstantTimeCompare(want, []byte(code)) == 1
}

func DeleteSetupCode(dataDir string) error {
	err := os.Remove(setupCodePath(dataDir))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}
