package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// APIKey holds metadata for a bearer API token; the secret hash is never serialized.
type APIKey struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	Prefix     string `json:"prefix"`
	TokenHash  []byte `json:"-"`
	Scopes     string `json:"scopes"`
	ExpiresAt  int64  `json:"expiresAt"`
	LastUsedAt int64  `json:"lastUsedAt"`
	LastUsedIP string `json:"lastUsedIp"`
	CreatedAt  int64  `json:"createdAt"`
}

// APIKeys returns all API keys ordered by newest first.
func (s *Store) APIKeys(ctx context.Context) ([]APIKey, error) {
	list := []APIKey{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var k APIKey
		err := rows.Scan(&k.ID, &k.Name, &k.Prefix, &k.Scopes, &k.ExpiresAt, &k.LastUsedAt, &k.LastUsedIP, &k.CreatedAt)
		list = append(list, k)
		return err
	}, "SELECT id, name, prefix, scopes, expires_at, last_used_at, last_used_ip, created_at FROM api_key ORDER BY id DESC")
	return list, err
}

// CreateAPIKey inserts a new API key record and returns it.
func (s *Store) CreateAPIKey(ctx context.Context, name, prefix string, tokenHash []byte, scopes string, expiresAt int64) (APIKey, error) {
	now := time.Now().Unix()
	id, err := insert(ctx, s.db,
		"INSERT INTO api_key (name, prefix, token_hash, scopes, expires_at, last_used_at, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
		name, prefix, tokenHash, scopes, expiresAt, now)
	if err != nil {
		return APIKey{}, err
	}
	return APIKey{
		ID:        id,
		Name:      name,
		Prefix:    prefix,
		Scopes:    scopes,
		ExpiresAt: expiresAt,
		CreatedAt: now,
	}, nil
}

// DeleteAPIKey removes an API key by ID, returning ErrNotFound when absent.
func (s *Store) DeleteAPIKey(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM api_key WHERE id = ?", id)
}

// LookupAPIKeyByHash finds a non-expired API key by its SHA-256 token hash and updates last_used_at.
func (s *Store) LookupAPIKeyByHash(ctx context.Context, tokenHash []byte, now time.Time, ip string) (APIKey, bool, error) {
	var k APIKey
	err := s.db.QueryRowContext(ctx,
		"SELECT id, name, prefix, scopes, expires_at, last_used_at, last_used_ip, created_at FROM api_key WHERE token_hash = ?",
		tokenHash,
	).Scan(&k.ID, &k.Name, &k.Prefix, &k.Scopes, &k.ExpiresAt, &k.LastUsedAt, &k.LastUsedIP, &k.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return APIKey{}, false, nil
	}
	if err != nil {
		return APIKey{}, false, err
	}
	ts := now.Unix()
	if k.ExpiresAt > 0 && k.ExpiresAt <= ts {
		return APIKey{}, false, nil
	}
	_, _ = s.db.ExecContext(ctx, "UPDATE api_key SET last_used_at = ?, last_used_ip = ? WHERE id = ?", ts, ip, k.ID)
	k.LastUsedAt = ts
	k.LastUsedIP = ip
	return k, true, nil
}
