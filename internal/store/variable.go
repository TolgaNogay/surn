package store

import (
	"context"
	"database/sql"
	"errors"

	"surn/internal/project"
)

// Variable is an environment variable of an app, with an encrypted value.
type Variable struct {
	Name   string
	Sealed []byte
}

// AppVariable holds an encrypted variable alongside its order and scope flags.
type AppVariable struct {
	Name      string `json:"name"`
	Sealed    []byte `json:"-"`
	Position  int    `json:"position"`
	Buildtime bool   `json:"buildtime"`
	Runtime   bool   `json:"runtime"`
	Literal   bool   `json:"literal"`
}

// VariableSettings lists an app's stored environment variable preferences.
func (s *Store) VariableSettings(ctx context.Context, appID int64) (project.VariableSettings, error) {
	out := project.VariableSettings{Order: "name", BuildSecrets: "args", LogValues: "hide"}
	if _, err := s.App(ctx, appID); err != nil {
		return out, err
	}
	var inc int
	err := s.db.QueryRowContext(ctx,
		"SELECT var_order, build_secrets, include_defaults, log_values FROM variable_settings WHERE app_id = ?",
		appID,
	).Scan(&out.Order, &out.BuildSecrets, &inc, &out.LogValues)
	if errors.Is(err, sql.ErrNoRows) {
		return out, nil
	}
	out.IncludeDefaults = inc != 0
	return out, err
}

// SetVariableSettings stores an app's environment variable preferences.
func (s *Store) SetVariableSettings(ctx context.Context, appID int64, cfg project.VariableSettings) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM app WHERE id = ?", appID).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		_, err := tx.ExecContext(ctx, `
			INSERT INTO variable_settings (app_id, var_order, build_secrets, include_defaults, log_values)
			VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (app_id) DO UPDATE SET
				var_order = excluded.var_order,
				build_secrets = excluded.build_secrets,
				include_defaults = excluded.include_defaults,
				log_values = excluded.log_values`,
			appID, cfg.Order, cfg.BuildSecrets, boolInt(cfg.IncludeDefaults), cfg.LogValues,
		)
		return err
	})
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// AppVariables lists an app's variables in its configured order.
func (s *Store) AppVariables(ctx context.Context, appID int64) ([]AppVariable, error) {
	cfg, err := s.VariableSettings(ctx, appID)
	if err != nil {
		return nil, err
	}
	orderBy := "ORDER BY name"
	if cfg.Order == "created" {
		orderBy = "ORDER BY position, name"
	}
	var list []AppVariable
	err = s.eachRow(ctx, func(rows *sql.Rows) error {
		var v AppVariable
		var bt, rt, lit int
		if err := rows.Scan(&v.Name, &v.Sealed, &v.Position, &bt, &rt, &lit); err != nil {
			return err
		}
		v.Buildtime = bt != 0
		v.Runtime = rt != 0
		v.Literal = lit != 0
		list = append(list, v)
		return nil
	}, "SELECT name, sealed, position, buildtime, runtime, literal FROM variable WHERE app_id = ? "+orderBy, appID)
	return list, err
}

// Variables lists those of an app in its configured order.
func (s *Store) Variables(ctx context.Context, appID int64) ([]Variable, error) {
	all, err := s.AppVariables(ctx, appID)
	if err != nil {
		return nil, err
	}
	list := make([]Variable, len(all))
	for i, v := range all {
		list[i] = Variable{Name: v.Name, Sealed: v.Sealed}
	}
	return list, nil
}

// SetVariables adds the variables or replaces their values, all or none of them.
func (s *Store) SetVariables(ctx context.Context, appID int64, list []Variable) error {
	rich := make([]AppVariable, len(list))
	for i, v := range list {
		rich[i] = AppVariable{Name: v.Name, Sealed: v.Sealed, Runtime: true}
	}
	return s.SetAppVariables(ctx, appID, rich)
}

// SetAppVariables adds or updates variables and their scope flags in one transaction.
func (s *Store) SetAppVariables(ctx context.Context, appID int64, list []AppVariable) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var nextPos int
		if err := tx.QueryRowContext(ctx, "SELECT COALESCE(MAX(position), 0) + 1 FROM variable WHERE app_id = ?", appID).Scan(&nextPos); err != nil {
			return err
		}
		for _, v := range list {
			_, err := insert(ctx, tx, `
				INSERT INTO variable (app_id, name, sealed, position, buildtime, runtime, literal)
				VALUES (?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT (app_id, name) DO UPDATE SET
					sealed = excluded.sealed,
					buildtime = excluded.buildtime,
					runtime = excluded.runtime,
					literal = excluded.literal`,
				appID, v.Name, v.Sealed, nextPos, boolInt(v.Buildtime), boolInt(v.Runtime), boolInt(v.Literal),
			)
			if err != nil {
				return err
			}
			nextPos++
		}
		return nil
	})
}

// ReplaceAppVariables replaces all variables of an app in the given order.
func (s *Store) ReplaceAppVariables(ctx context.Context, appID int64, list []AppVariable) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM app WHERE id = ?", appID).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM variable WHERE app_id = ?", appID); err != nil {
			return err
		}
		for i, v := range list {
			if _, err := insert(ctx, tx, `
				INSERT INTO variable (app_id, name, sealed, position, buildtime, runtime, literal)
				VALUES (?, ?, ?, ?, ?, ?, ?)`,
				appID, v.Name, v.Sealed, i+1, boolInt(v.Buildtime), boolInt(v.Runtime), boolInt(v.Literal),
			); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteVariable(ctx context.Context, appID int64, name string) error {
	return s.change(ctx, "DELETE FROM variable WHERE app_id = ? AND name = ?", appID, name)
}
