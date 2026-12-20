package deployer

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"

	"surn/internal/auth"
	"surn/internal/store"
)

func webhookLabel(appID int64) string {
	return fmt.Sprintf("webhook:%d", appID)
}

func randomWebhookToken() (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func randomWebhookSecret() (string, error) {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

// Webhook returns an app's webhook configuration, provisioning a token and secret on first access.
func (d *Deployer) Webhook(ctx context.Context, appID int64) (store.AppWebhook, error) {
	if _, err := d.store.App(ctx, appID); err != nil {
		return store.AppWebhook{}, err
	}
	w, err := d.store.Webhook(ctx, appID)
	if err == nil {
		return w, nil
	}
	if !errors.Is(err, store.ErrNotFound) {
		return store.AppWebhook{}, err
	}
	token, err := randomWebhookToken()
	if err != nil {
		return store.AppWebhook{}, err
	}
	secret, err := randomWebhookSecret()
	if err != nil {
		return store.AppWebhook{}, err
	}
	sealed, err := auth.Seal(d.dataDir, webhookLabel(appID), []byte(secret))
	if err != nil {
		return store.AppWebhook{}, err
	}
	w = store.AppWebhook{
		AppID:        appID,
		Enabled:      false,
		Token:        token,
		SealedSecret: sealed,
	}
	if err := d.store.UpsertWebhook(ctx, w); err != nil {
		return store.AppWebhook{}, err
	}
	return w, nil
}

// UnsealWebhookSecret decrypts the signing secret from a stored webhook.
func (d *Deployer) UnsealWebhookSecret(w store.AppWebhook) (string, error) {
	plain, err := auth.Unseal(d.dataDir, webhookLabel(w.AppID), w.SealedSecret)
	if err != nil {
		return "", fmt.Errorf("open webhook secret: %w", err)
	}
	return string(plain), nil
}

// WebhookSecret returns the decrypted signing secret for appID.
func (d *Deployer) WebhookSecret(ctx context.Context, appID int64) (string, error) {
	w, err := d.Webhook(ctx, appID)
	if err != nil {
		return "", err
	}
	return d.UnsealWebhookSecret(w)
}

// UpdateWebhook updates enabled status and optional branch filter for an app's webhook.
func (d *Deployer) UpdateWebhook(ctx context.Context, appID int64, enabled bool, branch string) (store.AppWebhook, error) {
	w, err := d.Webhook(ctx, appID)
	if err != nil {
		return store.AppWebhook{}, err
	}
	w.Enabled = enabled
	w.Branch = branch
	if err := d.store.UpsertWebhook(ctx, w); err != nil {
		return store.AppWebhook{}, err
	}
	return w, nil
}

// RotateWebhook replaces the webhook URL token and/or signing secret and returns the current plaintext secret.
func (d *Deployer) RotateWebhook(ctx context.Context, appID int64, rotateToken, rotateSecret bool) (store.AppWebhook, string, error) {
	w, err := d.Webhook(ctx, appID)
	if err != nil {
		return store.AppWebhook{}, "", err
	}
	secret, err := d.UnsealWebhookSecret(w)
	if err != nil {
		return store.AppWebhook{}, "", err
	}
	if rotateToken {
		token, err := randomWebhookToken()
		if err != nil {
			return store.AppWebhook{}, "", err
		}
		w.Token = token
	}
	if rotateSecret {
		secret, err = randomWebhookSecret()
		if err != nil {
			return store.AppWebhook{}, "", err
		}
		sealed, err := auth.Seal(d.dataDir, webhookLabel(appID), []byte(secret))
		if err != nil {
			return store.AppWebhook{}, "", err
		}
		w.SealedSecret = sealed
	}
	if err := d.store.UpsertWebhook(ctx, w); err != nil {
		return store.AppWebhook{}, "", err
	}
	return w, secret, nil
}
