package store

import (
	"context"
	"database/sql"
	"time"
)

type Passkey struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	CreatedAt    int64  `json:"createdAt"`
	LastUsedAt   int64  `json:"lastUsedAt"`
	CredentialID []byte `json:"-"`
	Data         []byte `json:"-"`
}

func (s *Store) PasskeyHandle(ctx context.Context) ([]byte, error) {
	var handle []byte
	err := s.db.QueryRowContext(ctx, "SELECT handle FROM passkey_user WHERE id=1").Scan(&handle)
	return handle, err
}
func (s *Store) Passkeys(ctx context.Context) ([]Passkey, error) {
	list := []Passkey{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var p Passkey
		err := rows.Scan(&p.ID, &p.CredentialID, &p.Name, &p.Data, &p.CreatedAt, &p.LastUsedAt)
		list = append(list, p)
		return err
	}, "SELECT id,credential_id,name,data,created_at,last_used_at FROM passkey ORDER BY id")
	return list, err
}
func (s *Store) AddPasskey(ctx context.Context, name string, credentialID, data []byte) (Passkey, error) {
	p := Passkey{Name: name, CredentialID: credentialID, Data: data, CreatedAt: time.Now().Unix()}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		result, err := tx.ExecContext(ctx, "INSERT INTO passkey(credential_id,name,data,created_at) SELECT ?,?,?,? WHERE (SELECT count(*) FROM passkey)<20", credentialID, name, data, p.CreatedAt)
		if err := requireRow(result, err, ErrNotEmpty); err != nil {
			return err
		}
		p.ID, err = result.LastInsertId()
		return err
	})
	return p, err
}

// Compare the old record so concurrent assertions cannot overwrite a newer counter,
// and a credential revoked during verification cannot create a new session.
func (s *Store) UpdatePasskey(ctx context.Context, id int64, before, after []byte) error {
	return s.change(ctx, "UPDATE passkey SET data=?,last_used_at=? WHERE id=? AND data=?", after, time.Now().Unix(), id, before)
}
func (s *Store) DeletePasskey(ctx context.Context, id int64) error {
	return s.change(ctx, "DELETE FROM passkey WHERE id=?", id)
}
