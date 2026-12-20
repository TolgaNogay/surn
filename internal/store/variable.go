package store

import (
	"context"
	"database/sql"
)

// Variable is an environment variable of an app, with an encrypted value.
type Variable struct {
	Name   string
	Sealed []byte
}

// Variables lists those of an app by name.
func (s *Store) Variables(ctx context.Context, appID int64) ([]Variable, error) {
	var list []Variable
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var v Variable
		err := rows.Scan(&v.Name, &v.Sealed)
		list = append(list, v)
		return err
	}, "SELECT name, sealed FROM variable WHERE app_id = ? ORDER BY name", appID)
	return list, err
}

// SetVariables adds the variables or replaces their values, all or none of them.
func (s *Store) SetVariables(ctx context.Context, appID int64, list []Variable) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		for _, v := range list {
			_, err := insert(ctx, tx, "INSERT INTO variable (app_id, name, sealed) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET sealed = excluded.sealed",
				appID, v.Name, v.Sealed)
			if err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteVariable(ctx context.Context, appID int64, name string) error {
	return s.change(ctx, "DELETE FROM variable WHERE app_id = ? AND name = ?", appID, name)
}
