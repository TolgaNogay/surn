package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type CloudflareIntegration struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	TokenSealed []byte `json:"-"`
	CreatedAt   int64  `json:"createdAt"`
	UpdatedAt   int64  `json:"updatedAt"`
}

func (s *Store) CloudflareIntegrations(ctx context.Context) ([]CloudflareIntegration, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, token_sealed, created_at, updated_at
		FROM cloudflare_integration
		ORDER BY id DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []CloudflareIntegration{}
	for rows.Next() {
		var item CloudflareIntegration
		if err := rows.Scan(&item.ID, &item.Name, &item.TokenSealed, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

func (s *Store) CloudflareIntegration(ctx context.Context, id int64) (CloudflareIntegration, error) {
	var item CloudflareIntegration
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, token_sealed, created_at, updated_at
		FROM cloudflare_integration
		WHERE id = ?`, id,
	).Scan(&item.ID, &item.Name, &item.TokenSealed, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return CloudflareIntegration{}, ErrNotFound
	}
	return item, err
}

func (s *Store) CreateCloudflareIntegration(ctx context.Context, name string, tokenSealed []byte, now time.Time) (CloudflareIntegration, error) {
	ts := now.Unix()
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO cloudflare_integration (name, token_sealed, created_at, updated_at)
		VALUES (?, ?, ?, ?)`,
		name, tokenSealed, ts, ts,
	)
	if err != nil {
		return CloudflareIntegration{}, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return CloudflareIntegration{}, err
	}
	return CloudflareIntegration{
		ID:          id,
		Name:        name,
		TokenSealed: tokenSealed,
		CreatedAt:   ts,
		UpdatedAt:   ts,
	}, nil
}

func (s *Store) DeleteCloudflareIntegration(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, `DELETE FROM cloudflare_integration WHERE id = ?`, id)
}
