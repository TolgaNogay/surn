package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// RemoteServer represents an additional SSH-connected or cloud-provisioned server.
type RemoteServer struct {
	ID              int64
	Name            string
	Description     string
	Provider        string
	SealedAddress   []byte
	SSHKeyID        int64
	SSHUser         string
	SSHPort         int
	TimeoutSec      int
	Timezone        string
	WildcardDomain  string
	ImageScanning   bool
	Reachable       bool
	LastValidatedAt int64
	CreatedAt       int64
	UpdatedAt       int64
}

func scanRemoteServer(row interface{ Scan(...any) error }) (RemoteServer, error) {
	var r RemoteServer
	var imgScan, reachable int
	err := row.Scan(
		&r.ID, &r.Name, &r.Description, &r.Provider, &r.SealedAddress,
		&r.SSHKeyID, &r.SSHUser, &r.SSHPort, &r.TimeoutSec, &r.Timezone,
		&r.WildcardDomain, &imgScan, &reachable, &r.LastValidatedAt, &r.CreatedAt, &r.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrNotFound
	}
	r.ImageScanning = imgScan != 0
	r.Reachable = reachable != 0
	return r, err
}

// RemoteServers lists all added remote servers, oldest first.
func (s *Store) RemoteServers(ctx context.Context) ([]RemoteServer, error) {
	list := []RemoteServer{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		r, err := scanRemoteServer(rows)
		list = append(list, r)
		return err
	}, `SELECT id, name, description, provider, sealed_address, ssh_key_id, ssh_user, ssh_port,
		       timeout_sec, timezone, wildcard_domain, image_scanning, reachable, last_validated_at, created_at, updated_at
		FROM remote_server ORDER BY id`)
	return list, err
}

// RemoteServer returns one remote server by ID, or ErrNotFound.
func (s *Store) RemoteServer(ctx context.Context, id int64) (RemoteServer, error) {
	return scanRemoteServer(s.db.QueryRowContext(ctx, `
		SELECT id, name, description, provider, sealed_address, ssh_key_id, ssh_user, ssh_port,
		       timeout_sec, timezone, wildcard_domain, image_scanning, reachable, last_validated_at, created_at, updated_at
		FROM remote_server WHERE id = ?`, id))
}

// CreateRemoteServer inserts a new remote server row.
func (s *Store) CreateRemoteServer(ctx context.Context, in RemoteServer, now time.Time) (RemoteServer, error) {
	ts := now.Unix()
	id, err := insert(ctx, s.db, `
		INSERT INTO remote_server (
			name, description, provider, sealed_address, ssh_key_id, ssh_user, ssh_port,
			timeout_sec, timezone, wildcard_domain, image_scanning, reachable, last_validated_at, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		in.Name, in.Description, in.Provider, in.SealedAddress, in.SSHKeyID, in.SSHUser, in.SSHPort,
		in.TimeoutSec, in.Timezone, in.WildcardDomain, boolInt(in.ImageScanning), boolInt(in.Reachable),
		in.LastValidatedAt, ts, ts,
	)
	if err != nil {
		return RemoteServer{}, err
	}
	return s.RemoteServer(ctx, id)
}

// UpdateRemoteServer updates an existing remote server row.
func (s *Store) UpdateRemoteServer(ctx context.Context, id int64, in RemoteServer, now time.Time) (RemoteServer, error) {
	err := s.change(ctx, `
		UPDATE remote_server
		SET name = ?, description = ?, provider = ?, sealed_address = ?, ssh_key_id = ?, ssh_user = ?, ssh_port = ?,
		    timeout_sec = ?, timezone = ?, wildcard_domain = ?, image_scanning = ?, reachable = ?, last_validated_at = ?, updated_at = ?
		WHERE id = ?`,
		in.Name, in.Description, in.Provider, in.SealedAddress, in.SSHKeyID, in.SSHUser, in.SSHPort,
		in.TimeoutSec, in.Timezone, in.WildcardDomain, boolInt(in.ImageScanning), boolInt(in.Reachable),
		in.LastValidatedAt, now.Unix(), id,
	)
	if err != nil {
		return RemoteServer{}, err
	}
	return s.RemoteServer(ctx, id)
}

// DeleteRemoteServer removes a remote server by ID.
func (s *Store) DeleteRemoteServer(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM remote_server WHERE id = ?", id)
}

// TotalResources returns the total number of apps/services/databases across all projects.
func (s *Store) TotalResources(ctx context.Context) (int, error) {
	var total int
	err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM app").Scan(&total)
	return total, err
}
