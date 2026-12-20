package store

import (
	"context"
	"database/sql"
)

type Domain struct {
	Host      string `json:"host"`
	HTTP      bool   `json:"http"`
	Port      int    `json:"port"` // zero follows the deployed port
	Path      string `json:"path"` // link suffix, never interpreted by Caddy
	NoIndex   bool   `json:"noIndex"`
	Redirect  bool   `json:"redirect"` // to the first domain
	Permanent bool   `json:"permanent"`
}

func (s *Store) Domains(ctx context.Context, id int64) ([]Domain, error) {
	list := []Domain{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var d Domain
		if err := rows.Scan(&d.Host, &d.HTTP, &d.Port, &d.Path, &d.NoIndex, &d.Redirect, &d.Permanent); err != nil {
			return err
		}
		list = append(list, d)
		return nil
	}, `SELECT host,http_only,domain_route.port,path,no_index,redirect,permanent FROM domain_route JOIN app ON app.id=app_id WHERE app_id=? ORDER BY host=app.domain DESC,domain_route.rowid`, id)
	return list, err
}

func (s *Store) SetDomains(ctx context.Context, id int64, list []Domain) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	primary := ""
	if len(list) > 0 {
		primary = list[0].Host
	}
	// Clear before promoting an existing alias to primary.
	for _, host := range []string{"", primary} {
		res, err := tx.ExecContext(ctx, "UPDATE app SET domain=? WHERE id=?", host, id)
		if err = requireRow(res, writeError(err, ErrNotFound), ErrNotFound); err != nil {
			return err
		}
	}
	for _, d := range list {
		res, err := tx.ExecContext(ctx, `INSERT INTO domain_route(app_id,host,http_only,port,path,no_index,redirect,permanent)
 VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(host) DO UPDATE SET http_only=excluded.http_only,port=excluded.port,path=excluded.path,no_index=excluded.no_index,redirect=excluded.redirect,permanent=excluded.permanent WHERE domain_route.app_id=excluded.app_id`, id, d.Host, d.HTTP, d.Port, d.Path, d.NoIndex, d.Redirect, d.Permanent)
		if err = requireRow(res, writeError(err, ErrNotFound), ErrDomainTaken); err != nil {
			return err
		}
	}
	return tx.Commit()
}
