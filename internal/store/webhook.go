package store

import (
	"context"
	"database/sql"
	"errors"
)

// AppWebhook configures automatic git push deployments for an app.
type AppWebhook struct {
	AppID           int64  `json:"appId"`
	Enabled         bool   `json:"enabled"`
	Token           string `json:"token"`
	SealedSecret    []byte `json:"-"`
	Branch          string `json:"branch"`
	LastTriggeredAt int64  `json:"lastTriggeredAt"`
	LastStatus      string `json:"lastStatus"`
	LastEvent       string `json:"lastEvent"`
}

const webhookColumns = "app_id, enabled, token, sealed_secret, branch_filter, last_triggered_at, last_status, last_event"

func scanWebhook(row interface{ Scan(...any) error }) (AppWebhook, error) {
	var w AppWebhook
	var enabled int
	err := row.Scan(&w.AppID, &enabled, &w.Token, &w.SealedSecret, &w.Branch, &w.LastTriggeredAt, &w.LastStatus, &w.LastEvent)
	if errors.Is(err, sql.ErrNoRows) {
		return w, ErrNotFound
	}
	w.Enabled = enabled != 0
	return w, err
}

func (s *Store) Webhook(ctx context.Context, appID int64) (AppWebhook, error) {
	return scanWebhook(s.db.QueryRowContext(ctx, "SELECT "+webhookColumns+" FROM app_webhook WHERE app_id = ?", appID))
}

func (s *Store) WebhookByToken(ctx context.Context, token string) (AppWebhook, error) {
	return scanWebhook(s.db.QueryRowContext(ctx, "SELECT "+webhookColumns+" FROM app_webhook WHERE token = ?", token))
}

func (s *Store) UpsertWebhook(ctx context.Context, w AppWebhook) error {
	_, err := insert(ctx, s.db, `
		INSERT INTO app_webhook (app_id, enabled, token, sealed_secret, branch_filter)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT (app_id) DO UPDATE SET
			enabled = excluded.enabled,
			token = excluded.token,
			sealed_secret = excluded.sealed_secret,
			branch_filter = excluded.branch_filter`,
		w.AppID, boolInt(w.Enabled), w.Token, w.SealedSecret, w.Branch)
	return err
}

func (s *Store) RecordWebhookTrigger(ctx context.Context, appID int64, status, event string) error {
	return s.change(ctx,
		"UPDATE app_webhook SET last_triggered_at = unixepoch(), last_status = ?, last_event = ? WHERE app_id = ?",
		status, event, appID)
}
