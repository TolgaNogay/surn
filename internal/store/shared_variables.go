package store

import (
	"context"
	"database/sql"
	"errors"
)

type SharedVariable struct {
	Name      string `json:"name"`
	Sealed    []byte `json:"-"`
	Buildtime bool   `json:"buildtime"`
	Runtime   bool   `json:"runtime"`
	Literal   bool   `json:"literal"`
}

func (s *Store) SharedVariables(ctx context.Context, scope string, projectID int64) ([]SharedVariable, error) {
	if scope == "project" {
		var exists bool
		if err := s.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM project WHERE id = ?)", projectID).Scan(&exists); err != nil {
			return nil, err
		}
		if !exists {
			return nil, ErrNotFound
		}
	} else {
		projectID = 0
	}
	list := []SharedVariable{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var v SharedVariable
		var bt, rt, lit int
		if err := rows.Scan(&v.Name, &v.Sealed, &bt, &rt, &lit); err != nil {
			return err
		}
		v.Buildtime = bt != 0
		v.Runtime = rt != 0
		v.Literal = lit != 0
		list = append(list, v)
		return nil
	}, "SELECT name, sealed, buildtime, runtime, literal FROM shared_variable WHERE scope = ? AND project_id = ? ORDER BY name", scope, projectID)
	return list, err
}

func (s *Store) UpsertSharedVariables(ctx context.Context, scope string, projectID int64, list []SharedVariable) error {
	if scope != "project" {
		projectID = 0
	}
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if scope == "project" {
			var exists int
			if err := tx.QueryRowContext(ctx, "SELECT 1 FROM project WHERE id = ?", projectID).Scan(&exists); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return ErrNotFound
				}
				return err
			}
		}
		for _, v := range list {
			if _, err := insert(ctx, tx, `
				INSERT INTO shared_variable (scope, project_id, name, sealed, buildtime, runtime, literal)
				VALUES (?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (scope, project_id, name) DO UPDATE SET
					sealed = excluded.sealed,
					buildtime = excluded.buildtime,
					runtime = excluded.runtime,
					literal = excluded.literal`,
				scope, projectID, v.Name, v.Sealed, boolInt(v.Buildtime), boolInt(v.Runtime), boolInt(v.Literal),
			); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteSharedVariable(ctx context.Context, scope string, projectID int64, name string) error {
	if scope != "project" {
		projectID = 0
	}
	return s.change(ctx, "DELETE FROM shared_variable WHERE scope = ? AND project_id = ? AND name = ?", scope, projectID, name)
}
