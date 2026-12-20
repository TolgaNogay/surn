package store

import (
	"context"
	"database/sql"
	"errors"
)

// TwoFactor describes two-factor login. Secret is encrypted, and nil while it is off.
type TwoFactor struct {
	Secret        []byte
	RecoveryCodes int
}

func (s *Store) TwoFactor(ctx context.Context) (TwoFactor, error) {
	var tf TwoFactor
	err := s.db.QueryRowContext(ctx, "SELECT totp_secret, (SELECT count(*) FROM recovery_code) FROM admin").
		Scan(&tf.Secret, &tf.RecoveryCodes)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return tf, err
}

// EnableTwoFactor turns two-factor login on and ends every session except keepSession,
// as those were opened without a second step. It returns ErrTwoFactorOn if it is already on.
func (s *Store) EnableTwoFactor(ctx context.Context, secret []byte, usedStep int64, recoveryHashes [][]byte, keepSession []byte) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		res, err := tx.ExecContext(ctx,
			"UPDATE admin SET totp_secret = ?, totp_last_step = ? WHERE totp_secret IS NULL", secret, usedStep)
		if err := requireRow(res, err, ErrTwoFactorOn); err != nil {
			return err
		}
		for _, hash := range recoveryHashes {
			if _, err := tx.ExecContext(ctx, "INSERT INTO recovery_code (code_hash) VALUES (?)", hash); err != nil {
				return err
			}
		}
		_, err = tx.ExecContext(ctx, "DELETE FROM session WHERE token_hash <> ?", keepSession)
		return err
	})
}

func (s *Store) DisableTwoFactor(ctx context.Context) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "UPDATE admin SET totp_secret = NULL, totp_last_step = 0"); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM recovery_code")
		return err
	})
}

// UseTOTPStep marks a time step as used. It reports false if that step or a later one already was.
func (s *Store) UseTOTPStep(ctx context.Context, step int64) (bool, error) {
	return s.changesRow(ctx,
		"UPDATE admin SET totp_last_step = ?1 WHERE totp_secret IS NOT NULL AND totp_last_step < ?1", step)
}

// UseRecoveryCode deletes a recovery code. It reports false if there is no such code.
func (s *Store) UseRecoveryCode(ctx context.Context, hash []byte) (bool, error) {
	return s.changesRow(ctx, "DELETE FROM recovery_code WHERE code_hash = ?", hash)
}

func (s *Store) changesRow(ctx context.Context, query string, args ...any) (bool, error) {
	res, err := s.db.ExecContext(ctx, query, args...)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}

func (s *Store) inTx(ctx context.Context, f func(*sql.Tx) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := f(tx); err != nil {
		return err
	}
	return tx.Commit()
}
