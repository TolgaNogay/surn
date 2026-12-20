package store

import (
	"context"
	"database/sql"
	"errors"
)

// Avatar returns the profile photo, or ErrNotFound when there is none.
func (s *Store) Avatar(ctx context.Context) ([]byte, error) {
	var photo []byte
	err := s.db.QueryRowContext(ctx, "SELECT avatar FROM admin WHERE avatar IS NOT NULL").Scan(&photo)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return photo, err
}

// SetAvatar replaces the profile photo. A nil photo with an empty id removes it.
func (s *Store) SetAvatar(ctx context.Context, id string, photo []byte) error {
	res, err := s.db.ExecContext(ctx, "UPDATE admin SET avatar = ?, avatar_id = ?", photo, id)
	return requireRow(res, err, ErrNotFound)
}
