package auth

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
)

const sealKeyLen = 32

// Seal encrypts a secret for the database with AES-256-GCM. The key is a separate
// file, so a copy of the database alone reveals nothing. The label ties the
// result to its purpose: Unseal needs the same one.
func Seal(dataDir, label string, plain []byte) ([]byte, error) {
	if err := createSealKey(dataDir); err != nil {
		return nil, err
	}
	aead, err := sealCipher(dataDir)
	if err != nil {
		return nil, err
	}
	return aead.Seal(nil, nil, plain, []byte(label)), nil
}

func Unseal(dataDir, label string, sealed []byte) ([]byte, error) {
	aead, err := sealCipher(dataDir)
	if err != nil {
		return nil, err
	}
	return aead.Open(nil, nil, sealed, []byte(label))
}

func sealKeyPath(dataDir string) string { return filepath.Join(dataDir, "secret.key") }

func createSealKey(dataDir string) error {
	f, err := os.OpenFile(sealKeyPath(dataDir), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if errors.Is(err, fs.ErrExist) {
		return nil
	}
	if err != nil {
		return err
	}
	key := make([]byte, sealKeyLen)
	rand.Read(key) // never fails
	_, err = f.Write(key)
	return errors.Join(err, f.Sync(), f.Close())
}

func sealCipher(dataDir string) (cipher.AEAD, error) {
	key, err := os.ReadFile(sealKeyPath(dataDir))
	if err != nil {
		return nil, err
	}
	if len(key) != sealKeyLen {
		return nil, fmt.Errorf("%s is damaged: %d bytes instead of %d", sealKeyPath(dataDir), len(key), sealKeyLen)
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCMWithRandomNonce(block)
}
