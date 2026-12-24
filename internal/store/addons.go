package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type ServerAddon struct {
	ID          string `json:"id"`
	Enabled     bool   `json:"enabled"`
	TokenSealed []byte `json:"-"`
	HasToken    bool   `json:"hasToken"`
	ConfigJSON  string `json:"configJson"`
	UpdatedAt   int64  `json:"updatedAt"`
}

func (s *Store) ServerAddons(ctx context.Context) (map[string]ServerAddon, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, enabled, token_sealed, config_json, updated_at
		FROM server_addon`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]ServerAddon{}
	for rows.Next() {
		var a ServerAddon
		var enabled int
		if err := rows.Scan(&a.ID, &enabled, &a.TokenSealed, &a.ConfigJSON, &a.UpdatedAt); err != nil {
			return nil, err
		}
		a.Enabled = enabled == 1
		a.HasToken = len(a.TokenSealed) > 0
		out[a.ID] = a
	}
	return out, rows.Err()
}

func (s *Store) ServerAddon(ctx context.Context, id string) (ServerAddon, error) {
	var a ServerAddon
	var enabled int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, enabled, token_sealed, config_json, updated_at
		FROM server_addon
		WHERE id = ?`, id,
	).Scan(&a.ID, &enabled, &a.TokenSealed, &a.ConfigJSON, &a.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return ServerAddon{}, ErrNotFound
	}
	if err != nil {
		return ServerAddon{}, err
	}
	a.Enabled = enabled == 1
	a.HasToken = len(a.TokenSealed) > 0
	return a, nil
}

func (s *Store) SaveServerAddon(ctx context.Context, in ServerAddon, now time.Time) (ServerAddon, error) {
	ts := now.Unix()
	enabled := 0
	if in.Enabled {
		enabled = 1
	}
	cfg := in.ConfigJSON
	if cfg == "" {
		cfg = "{}"
	}
	sealed := in.TokenSealed
	if sealed == nil {
		sealed = []byte{}
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO server_addon (id, enabled, token_sealed, config_json, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			enabled = excluded.enabled,
			token_sealed = excluded.token_sealed,
			config_json = excluded.config_json,
			updated_at = excluded.updated_at`,
		in.ID, enabled, sealed, cfg, ts,
	); err != nil {
		return ServerAddon{}, err
	}
	in.HasToken = len(in.TokenSealed) > 0
	in.ConfigJSON = cfg
	in.UpdatedAt = ts
	return in, nil
}

func (s *Store) DeleteServerAddon(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM server_addon WHERE id = ?`, id)
	return err
}
