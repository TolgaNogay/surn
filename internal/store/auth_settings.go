package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// OAuthProvider holds one stored OAuth/OIDC provider configuration.
type OAuthProvider struct {
	Provider        string
	Enabled         bool
	ClientID        string
	SealedSecret    []byte
	ExtraURL        string
	Scopes          string
	ClockSkew       int
	ButtonLabel     string
	AllowCreate     bool
	UsePKCE         bool
	RequireVerified bool
	AutoJoin        bool
	UpdatedAt       int64
}

// AuthSettings holds instance-wide registration & OAuth settings.
type AuthSettings struct {
	DisablePasswordOnOAuth bool  `json:"disablePasswordOnOAuth"`
	UpdatedAt              int64 `json:"updatedAt"`
}

// AuthSettings returns saved registration/OAuth toggle or defaults when unset.
func (s *Store) AuthSettings(ctx context.Context) (AuthSettings, error) {
	var out AuthSettings
	var flag int
	err := s.db.QueryRowContext(ctx, `SELECT disable_password_on_oauth, updated_at FROM auth_settings WHERE id = 1`).Scan(&flag, &out.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return AuthSettings{}, nil
	}
	out.DisablePasswordOnOAuth = flag != 0
	return out, err
}

// SaveAuthSettings updates registration/OAuth global policy.
func (s *Store) SaveAuthSettings(ctx context.Context, disablePassword bool, now time.Time) (AuthSettings, error) {
	ts := now.Unix()
	flag := 0
	if disablePassword {
		flag = 1
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO auth_settings (id, disable_password_on_oauth, updated_at)
		VALUES (1, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			disable_password_on_oauth = excluded.disable_password_on_oauth,
			updated_at = excluded.updated_at`,
		flag, ts,
	)
	if err != nil {
		return AuthSettings{}, err
	}
	return AuthSettings{DisablePasswordOnOAuth: disablePassword, UpdatedAt: ts}, nil
}

// OAuthProviders returns all persisted provider configurations keyed by provider ID.
func (s *Store) OAuthProviders(ctx context.Context) (map[string]OAuthProvider, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT provider, enabled, client_id, sealed_secret, extra_url, scopes,
		       clock_skew, button_label, allow_create, use_pkce, require_verified, auto_join, updated_at
		FROM oauth_provider`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := map[string]OAuthProvider{}
	for rows.Next() {
		var p OAuthProvider
		var enabled, allowCreate, usePKCE, requireVerified, autoJoin int
		if err := rows.Scan(
			&p.Provider, &enabled, &p.ClientID, &p.SealedSecret, &p.ExtraURL, &p.Scopes,
			&p.ClockSkew, &p.ButtonLabel, &allowCreate, &usePKCE, &requireVerified, &autoJoin, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		p.Enabled = enabled != 0
		p.AllowCreate = allowCreate != 0
		p.UsePKCE = usePKCE != 0
		p.RequireVerified = requireVerified != 0
		p.AutoJoin = autoJoin != 0
		out[p.Provider] = p
	}
	return out, rows.Err()
}

// OAuthProvider returns a single saved provider or ErrNotFound if not saved yet.
func (s *Store) OAuthProvider(ctx context.Context, name string) (OAuthProvider, error) {
	var p OAuthProvider
	var enabled, allowCreate, usePKCE, requireVerified, autoJoin int
	err := s.db.QueryRowContext(ctx, `
		SELECT provider, enabled, client_id, sealed_secret, extra_url, scopes,
		       clock_skew, button_label, allow_create, use_pkce, require_verified, auto_join, updated_at
		FROM oauth_provider WHERE provider = ?`, name,
	).Scan(
		&p.Provider, &enabled, &p.ClientID, &p.SealedSecret, &p.ExtraURL, &p.Scopes,
		&p.ClockSkew, &p.ButtonLabel, &allowCreate, &usePKCE, &requireVerified, &autoJoin, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return OAuthProvider{}, ErrNotFound
	}
	p.Enabled = enabled != 0
	p.AllowCreate = allowCreate != 0
	p.UsePKCE = usePKCE != 0
	p.RequireVerified = requireVerified != 0
	p.AutoJoin = autoJoin != 0
	return p, err
}

// SaveOAuthProvider persists one OAuth/OIDC provider row.
func (s *Store) SaveOAuthProvider(ctx context.Context, p OAuthProvider, now time.Time) (OAuthProvider, error) {
	ts := now.Unix()
	boolInt := func(b bool) int {
		if b {
			return 1
		}
		return 0
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO oauth_provider (
			provider, enabled, client_id, sealed_secret, extra_url, scopes,
			clock_skew, button_label, allow_create, use_pkce, require_verified, auto_join, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(provider) DO UPDATE SET
			enabled = excluded.enabled,
			client_id = excluded.client_id,
			sealed_secret = excluded.sealed_secret,
			extra_url = excluded.extra_url,
			scopes = excluded.scopes,
			clock_skew = excluded.clock_skew,
			button_label = excluded.button_label,
			allow_create = excluded.allow_create,
			use_pkce = excluded.use_pkce,
			require_verified = excluded.require_verified,
			auto_join = excluded.auto_join,
			updated_at = excluded.updated_at`,
		p.Provider, boolInt(p.Enabled), p.ClientID, p.SealedSecret, p.ExtraURL, p.Scopes,
		p.ClockSkew, p.ButtonLabel, boolInt(p.AllowCreate), boolInt(p.UsePKCE),
		boolInt(p.RequireVerified), boolInt(p.AutoJoin), ts,
	)
	if err != nil {
		return OAuthProvider{}, err
	}
	p.UpdatedAt = ts
	return p, nil
}
