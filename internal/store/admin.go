package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type Admin struct {
	FullName, Username, Email, PasswordHash string
	CreatedAt                               time.Time
	AvatarID                                string // empty without a profile photo
}

func (s *Store) HasAdmin(ctx context.Context) (bool, error) {
	var has bool
	err := s.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM admin)").Scan(&has)
	return has, err
}

// CreateAdmin stores the one admin, or returns ErrAdminExists.
func (s *Store) CreateAdmin(ctx context.Context, a Admin) error {
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO admin (id, full_name, username, email, password_hash, created_at)
		VALUES (1, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
		a.FullName, a.Username, a.Email, a.PasswordHash, time.Now().Unix())
	return requireRow(res, err, ErrAdminExists)
}

// AdminByLogin finds the admin by username or email, both stored in lower case.
func (s *Store) AdminByLogin(ctx context.Context, login string) (Admin, error) {
	return s.admin(ctx, "WHERE username = ?1 OR email = ?1", login)
}

func (s *Store) Admin(ctx context.Context) (Admin, error) { return s.admin(ctx, "") }

func (s *Store) admin(ctx context.Context, where string, args ...any) (Admin, error) {
	var a Admin
	var created int64
	err := s.db.QueryRowContext(ctx,
		"SELECT full_name, username, email, password_hash, created_at, avatar_id FROM admin "+where, args...).
		Scan(&a.FullName, &a.Username, &a.Email, &a.PasswordHash, &created, &a.AvatarID)
	if errors.Is(err, sql.ErrNoRows) {
		return Admin{}, ErrNotFound
	}
	a.CreatedAt = time.Unix(created, 0)
	return a, err
}

// SetPassword replaces the password hash and ends every session.
func (s *Store) SetPassword(ctx context.Context, hash string) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx, "UPDATE admin SET password_hash = ?", hash)
		if err := requireRow(res, err, ErrNotFound); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM session")
		return err
	})
}

func requireRow(res sql.Result, err, none error) error {
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err == nil && n == 0 {
		return none
	}
	return err
}

func (s *Store) UpdateProfile(ctx context.Context, name, username, email string) error {
	return s.change(ctx, "UPDATE admin SET full_name=?,username=?,email=? WHERE id=1", name, username, email)
}
