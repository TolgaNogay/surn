package deployer

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/pem"
	"fmt"
	"strings"

	"golang.org/x/crypto/ssh"

	"surn/internal/auth"
	"surn/internal/store"
)

func sshKeyLabel(id int64) string {
	return fmt.Sprintf("sshkey:%d", id)
}

// CreateGeneratedSSHKey generates a new Ed25519 deploy key pair and stores the sealed private key.
func (d *Deployer) CreateGeneratedSSHKey(ctx context.Context, name string) (store.SSHKey, error) {
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return store.SSHKey{}, err
	}
	block, err := ssh.MarshalPrivateKey(priv, name)
	if err != nil {
		return store.SSHKey{}, err
	}
	privPEM := string(pem.EncodeToMemory(block))
	sshPub, err := ssh.NewPublicKey(pub)
	if err != nil {
		return store.SSHKey{}, err
	}
	pubStr := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(sshPub)))
	fp := ssh.FingerprintSHA256(sshPub)
	return d.sealAndSaveSSHKey(ctx, name, pubStr, fp, privPEM)
}

// ImportSSHKey validates an unencrypted OpenSSH private key, derives its public key, and stores it sealed.
func (d *Deployer) ImportSSHKey(ctx context.Context, name, privateKeyPEM string) (store.SSHKey, error) {
	trimmed := strings.TrimSpace(privateKeyPEM) + "\n"
	signer, err := ssh.ParsePrivateKey([]byte(trimmed))
	if err != nil {
		return store.SSHKey{}, err
	}
	pubStr := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(signer.PublicKey())))
	fp := ssh.FingerprintSHA256(signer.PublicKey())
	return d.sealAndSaveSSHKey(ctx, name, pubStr, fp, trimmed)
}

func (d *Deployer) sealAndSaveSSHKey(ctx context.Context, name, pubKey, fingerprint, privPEM string) (store.SSHKey, error) {
	created, err := d.store.CreateSSHKey(ctx, name, pubKey, fingerprint, []byte{})
	if err != nil {
		return store.SSHKey{}, err
	}
	sealed, err := auth.Seal(d.dataDir, sshKeyLabel(created.ID), []byte(privPEM))
	if err != nil {
		_ = d.store.DeleteSSHKey(ctx, created.ID)
		return store.SSHKey{}, err
	}
	if err := d.store.SetSSHKeySealed(ctx, created.ID, sealed); err != nil {
		_ = d.store.DeleteSSHKey(ctx, created.ID)
		return store.SSHKey{}, err
	}
	created.SealedKey = sealed
	return created, nil
}

// SSHPrivateKey decrypts the PEM private key for keyID.
func (d *Deployer) SSHPrivateKey(ctx context.Context, keyID int64) (string, error) {
	k, err := d.store.SSHKey(ctx, keyID)
	if err != nil {
		return "", err
	}
	plain, err := auth.Unseal(d.dataDir, sshKeyLabel(k.ID), k.SealedKey)
	if err != nil {
		return "", fmt.Errorf("open ssh key %d: %w", keyID, err)
	}
	return string(plain), nil
}
