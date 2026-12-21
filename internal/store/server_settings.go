package store

import (
	"context"
	"time"
)

// ServerSettings holds the panel host connection, timezone, and validation state.
type ServerSettings struct {
	Name            string
	Description     string
	SealedAddress   []byte
	SSHUser         string
	SSHPort         int
	TimeoutSec      int
	Timezone        string
	WildcardDomain  string
	Reachable       bool
	LastValidatedAt int64
	UpdatedAt       int64
}

// ServerSettings returns the singleton local server connection settings.
func (s *Store) ServerSettings(ctx context.Context) (ServerSettings, error) {
	var out ServerSettings
	var reachable int
	err := s.db.QueryRowContext(ctx, `
		SELECT name, description, sealed_address, ssh_user, ssh_port,
		       timeout_sec, timezone, wildcard_domain, reachable, last_validated_at, updated_at
		FROM server_settings
		WHERE id = 1`,
	).Scan(
		&out.Name, &out.Description, &out.SealedAddress, &out.SSHUser, &out.SSHPort,
		&out.TimeoutSec, &out.Timezone, &out.WildcardDomain, &reachable, &out.LastValidatedAt, &out.UpdatedAt,
	)
	if err != nil {
		return ServerSettings{}, err
	}
	out.Reachable = reachable != 0
	return out, nil
}

// SaveServerSettings updates the singleton server settings row.
func (s *Store) SaveServerSettings(ctx context.Context, in ServerSettings, now time.Time) (ServerSettings, error) {
	ts := now.Unix()
	_, err := s.db.ExecContext(ctx, `
		UPDATE server_settings
		SET name = ?, description = ?, sealed_address = ?, ssh_user = ?, ssh_port = ?,
		    timeout_sec = ?, timezone = ?, wildcard_domain = ?, reachable = ?, last_validated_at = ?, updated_at = ?
		WHERE id = 1`,
		in.Name, in.Description, in.SealedAddress, in.SSHUser, in.SSHPort,
		in.TimeoutSec, in.Timezone, in.WildcardDomain, boolInt(in.Reachable), in.LastValidatedAt, ts,
	)
	if err != nil {
		return ServerSettings{}, err
	}
	return s.ServerSettings(ctx)
}
