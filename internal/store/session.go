package store

import (
	"context"
	"time"
)

func (s *Store) CreateSession(ctx context.Context, tokenHash []byte, expires time.Time) error {
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO session (token_hash, expires_at) VALUES (?, ?)", tokenHash, expires.Unix())
	return err
}

func (s *Store) SessionValid(ctx context.Context, tokenHash []byte, now time.Time) (bool, error) {
	var valid bool
	err := s.db.QueryRowContext(ctx,
		"SELECT EXISTS (SELECT 1 FROM session WHERE token_hash = ? AND expires_at > ?)",
		tokenHash, now.Unix()).Scan(&valid)
	return valid, err
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE token_hash = ?", tokenHash)
	return err
}

func (s *Store) DeleteExpiredSessions(ctx context.Context, now time.Time) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE expires_at <= ?", now.Unix())
	return err
}
