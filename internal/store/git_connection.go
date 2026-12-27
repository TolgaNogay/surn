package store

import (
	"context"
	"database/sql"
	"errors"
)

type GitConnection struct {
	Provider    string `json:"provider"`
	Origin      string `json:"origin"`
	Account     string `json:"account"`
	SealedToken []byte `json:"-"`
}

func (s *Store) GitConnection(ctx context.Context, provider string) (*GitConnection, error) {
	var c GitConnection
	err := s.db.QueryRowContext(ctx, "SELECT provider, origin, account FROM git_connection WHERE provider=?", provider).Scan(&c.Provider, &c.Origin, &c.Account)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return &c, err
}

func (s *Store) GitCredentials(ctx context.Context, origin string) (GitConnection, error) {
	var c GitConnection
	err := s.db.QueryRowContext(ctx, "SELECT provider, origin, account, sealed_token FROM git_connection WHERE origin=?", origin).Scan(&c.Provider, &c.Origin, &c.Account, &c.SealedToken)
	return c, err
}

func (s *Store) AddGitConnection(ctx context.Context, c GitConnection) error {
	_, err := s.db.ExecContext(ctx, "INSERT INTO git_connection(provider,origin,account,sealed_token) VALUES(?,?,?,?)", c.Provider, c.Origin, c.Account, c.SealedToken)
	return err
}

func (s *Store) DeleteGitConnection(ctx context.Context, provider string) error {
	return s.change(ctx, "DELETE FROM git_connection WHERE provider=?", provider)
}
