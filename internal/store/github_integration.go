package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// GitHubIntegration holds a configured GitHub App or PAT connection.
type GitHubIntegration struct {
	ID               int64  `json:"id"`
	Name             string `json:"name"`
	Account          string `json:"account"`
	APIURL           string `json:"apiUrl"`
	AppID            string `json:"appId"`
	InstallationID   string `json:"installationId"`
	ClientID         string `json:"clientId"`
	SealedToken      []byte `json:"-"`
	WebhookSecret    []byte `json:"-"`
	HasToken         bool   `json:"hasToken"`
	HasWebhookSecret bool   `json:"hasWebhookSecret"`
	LastCheckedAt    int64  `json:"lastCheckedAt"`
	LastStatus       string `json:"lastStatus"`
	CreatedAt        int64  `json:"createdAt"`
}

func scanGitHubIntegration(scan func(dest ...any) error) (GitHubIntegration, error) {
	var g GitHubIntegration
	err := scan(
		&g.ID, &g.Name, &g.Account, &g.APIURL, &g.AppID, &g.InstallationID, &g.ClientID,
		&g.SealedToken, &g.WebhookSecret, &g.LastCheckedAt, &g.LastStatus, &g.CreatedAt,
	)
	g.HasToken = len(g.SealedToken) > 0
	g.HasWebhookSecret = len(g.WebhookSecret) > 0
	return g, err
}

func (s *Store) GitHubIntegrations(ctx context.Context) ([]GitHubIntegration, error) {
	list := []GitHubIntegration{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		g, err := scanGitHubIntegration(rows.Scan)
		if err == nil {
			list = append(list, g)
		}
		return err
	}, `SELECT id, name, account, api_url, app_id, installation_id, client_id,
		sealed_token, webhook_secret, last_checked_at, last_status, created_at
		FROM github_integration ORDER BY id DESC`)
	return list, err
}

func (s *Store) GitHubIntegration(ctx context.Context, id int64) (GitHubIntegration, error) {
	row := s.db.QueryRowContext(ctx, `SELECT id, name, account, api_url, app_id, installation_id, client_id,
		sealed_token, webhook_secret, last_checked_at, last_status, created_at
		FROM github_integration WHERE id = ?`, id)
	g, err := scanGitHubIntegration(row.Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return g, ErrNotFound
	}
	return g, err
}

func (s *Store) CreateGitHubIntegration(ctx context.Context, g GitHubIntegration) (GitHubIntegration, error) {
	now := time.Now().Unix()
	id, err := insert(ctx, s.db, `INSERT INTO github_integration
		(name, account, api_url, app_id, installation_id, client_id, sealed_token, webhook_secret, last_checked_at, last_status, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?)`,
		g.Name, g.Account, g.APIURL, g.AppID, g.InstallationID, g.ClientID, g.SealedToken, g.WebhookSecret, now)
	if err != nil {
		return GitHubIntegration{}, err
	}
	g.ID = id
	g.CreatedAt = now
	g.HasToken = len(g.SealedToken) > 0
	g.HasWebhookSecret = len(g.WebhookSecret) > 0
	return g, nil
}

func (s *Store) UpdateGitHubIntegration(ctx context.Context, g GitHubIntegration) error {
	return s.change(ctx, `UPDATE github_integration
		SET name = ?, account = ?, api_url = ?, app_id = ?, installation_id = ?, client_id = ?, sealed_token = ?, webhook_secret = ?
		WHERE id = ?`,
		g.Name, g.Account, g.APIURL, g.AppID, g.InstallationID, g.ClientID, g.SealedToken, g.WebhookSecret, g.ID)
}

func (s *Store) SetGitHubIntegrationStatus(ctx context.Context, id int64, account, status string, checkedAt int64) error {
	return s.change(ctx, `UPDATE github_integration SET account = COALESCE(NULLIF(?, ''), account), last_status = ?, last_checked_at = ? WHERE id = ?`,
		account, status, checkedAt, id)
}

func (s *Store) DeleteGitHubIntegration(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM github_integration WHERE id = ?", id)
}
