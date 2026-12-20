package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type SSHKey struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	PublicKey   string `json:"publicKey"`
	Fingerprint string `json:"fingerprint"`
	SealedKey   []byte `json:"-"`
	CreatedAt   int64  `json:"createdAt"`
}

func (s *Store) SSHKeys(ctx context.Context) ([]SSHKey, error) {
	list := []SSHKey{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var k SSHKey
		err := rows.Scan(&k.ID, &k.Name, &k.PublicKey, &k.Fingerprint, &k.SealedKey, &k.CreatedAt)
		list = append(list, k)
		return err
	}, "SELECT id, name, public_key, fingerprint, sealed_key, created_at FROM ssh_key ORDER BY id")
	return list, err
}

func (s *Store) SSHKey(ctx context.Context, id int64) (SSHKey, error) {
	var k SSHKey
	err := s.db.QueryRowContext(ctx,
		"SELECT id, name, public_key, fingerprint, sealed_key, created_at FROM ssh_key WHERE id = ?", id,
	).Scan(&k.ID, &k.Name, &k.PublicKey, &k.Fingerprint, &k.SealedKey, &k.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return k, ErrNotFound
	}
	return k, err
}

func (s *Store) CreateSSHKey(ctx context.Context, name, publicKey, fingerprint string, sealedKey []byte) (SSHKey, error) {
	now := time.Now().Unix()
	id, err := insert(ctx, s.db,
		"INSERT INTO ssh_key (name, public_key, fingerprint, sealed_key, created_at) VALUES (?, ?, ?, ?, ?)",
		name, publicKey, fingerprint, sealedKey, now)
	if err != nil {
		return SSHKey{}, err
	}
	return SSHKey{ID: id, Name: name, PublicKey: publicKey, Fingerprint: fingerprint, SealedKey: sealedKey, CreatedAt: now}, nil
}

func (s *Store) SetSSHKeySealed(ctx context.Context, id int64, sealed []byte) error {
	return s.change(ctx, "UPDATE ssh_key SET sealed_key = ? WHERE id = ?", sealed, id)
}

func (s *Store) DeleteSSHKey(ctx context.Context, id int64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var count int
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM app WHERE ssh_key_id = ?", id).Scan(&count); err != nil {
			return err
		}
		if count > 0 {
			return ErrSSHKeyInUse
		}
		return s.remove(ctx, tx, "DELETE FROM ssh_key WHERE id = ?", id)
	})
}
