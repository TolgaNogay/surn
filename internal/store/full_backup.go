package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"
)

// FullBackupExecution records one full-site backup archive and its manifest summary.
type FullBackupExecution struct {
	ID             int64  `json:"id"`
	Status         string `json:"status"`
	Archive        string `json:"archive"`
	LocalPath      string `json:"-"`
	S3Key          string `json:"s3Key"`
	SizeBytes      int64  `json:"sizeBytes"`
	DurationMs     int64  `json:"durationMs"`
	LocalAvailable bool   `json:"localAvailable"`
	S3Available    bool   `json:"s3Available"`
	IncludeDB      bool   `json:"includeDb"`
	IncludeSecrets bool   `json:"includeSecrets"`
	IncludeMail    bool   `json:"includeMail"`
	IncludeVolumes bool   `json:"includeVolumes"`
	ManifestJSON   string `json:"manifestJson"`
	ErrorMessage   string `json:"errorMessage"`
	StartedAt      int64  `json:"startedAt"`
	FinishedAt     int64  `json:"finishedAt"`
}

// FullBackupSummary holds live counts of panel entities for manifest metadata.
type FullBackupSummary struct {
	Projects    int `json:"projects"`
	Apps        int `json:"apps"`
	Domains     int `json:"domains"`
	MailDomains int `json:"mailDomains"`
	Mailboxes   int `json:"mailboxes"`
	Volumes     int `json:"volumes"`
}

// FullBackupSummaryCounts returns live entity counts across the panel database.
func (s *Store) FullBackupSummaryCounts(ctx context.Context) (FullBackupSummary, error) {
	var out FullBackupSummary
	queries := []struct {
		sql  string
		dest *int
	}{
		{"SELECT COUNT(*) FROM project", &out.Projects},
		{"SELECT COUNT(*) FROM app", &out.Apps},
		{"SELECT COUNT(*) FROM domain_route", &out.Domains},
		{"SELECT COUNT(*) FROM mail_domain", &out.MailDomains},
		{"SELECT COUNT(*) FROM mail_mailbox", &out.Mailboxes},
		{"SELECT COUNT(*) FROM app_volume", &out.Volumes},
	}
	for _, q := range queries {
		if err := s.db.QueryRowContext(ctx, q.sql).Scan(q.dest); err != nil {
			return FullBackupSummary{}, err
		}
	}
	return out, nil
}

// AllAppVolumes returns every configured persistent app volume in the panel.
func (s *Store) AllAppVolumes(ctx context.Context) ([]AppVolume, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, app_id, mount_path FROM app_volume ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []AppVolume
	for rows.Next() {
		var v AppVolume
		if err := rows.Scan(&v.ID, &v.AppID, &v.MountPath); err != nil {
			return nil, err
		}
		out = append(out, v)
	}
	return out, rows.Err()
}

// CreateFullBackupExecution inserts a running full-site backup record.
func (s *Store) CreateFullBackupExecution(ctx context.Context, exec FullBackupExecution) (int64, error) {
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO full_backup_execution (
			status, archive, local_path, include_db, include_secrets, include_mail, include_volumes, started_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		exec.Status, exec.Archive, exec.LocalPath,
		boolInt(exec.IncludeDB), boolInt(exec.IncludeSecrets), boolInt(exec.IncludeMail), boolInt(exec.IncludeVolumes),
		exec.StartedAt,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// FinishFullBackupExecution updates a full-site backup record upon completion.
func (s *Store) FinishFullBackupExecution(ctx context.Context, id int64, status string, sizeBytes, durationMs int64, localAvail, s3Avail bool, s3Key, manifestJSON, errMsg string, finished time.Time) error {
	if manifestJSON == "" {
		manifestJSON = "{}"
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE full_backup_execution
		SET status = ?, size_bytes = ?, duration_ms = ?, local_available = ?, s3_available = ?,
		    s3_key = ?, manifest_json = ?, error_message = ?, finished_at = ?
		WHERE id = ?`,
		status, sizeBytes, durationMs, boolInt(localAvail), boolInt(s3Avail), s3Key, manifestJSON, errMsg, finished.Unix(), id,
	)
	return err
}

func scanFullBackupExecution(row interface{ Scan(...any) error }) (FullBackupExecution, error) {
	var e FullBackupExecution
	var localAvail, s3Avail, incDB, incSec, incMail, incVol int
	if err := row.Scan(
		&e.ID, &e.Status, &e.Archive, &e.LocalPath, &e.S3Key, &e.SizeBytes, &e.DurationMs,
		&localAvail, &s3Avail, &incDB, &incSec, &incMail, &incVol,
		&e.ManifestJSON, &e.ErrorMessage, &e.StartedAt, &e.FinishedAt,
	); err != nil {
		return FullBackupExecution{}, err
	}
	e.LocalAvailable = localAvail != 0
	e.S3Available = s3Avail != 0
	e.IncludeDB = incDB != 0
	e.IncludeSecrets = incSec != 0
	e.IncludeMail = incMail != 0
	e.IncludeVolumes = incVol != 0
	return e, nil
}

// FullBackupExecution fetches a single full-site backup record by ID.
func (s *Store) FullBackupExecution(ctx context.Context, id int64) (FullBackupExecution, error) {
	e, err := scanFullBackupExecution(s.db.QueryRowContext(ctx, `
		SELECT id, status, archive, local_path, s3_key, size_bytes, duration_ms,
		       local_available, s3_available, include_db, include_secrets, include_mail, include_volumes,
		       manifest_json, error_message, started_at, finished_at
		FROM full_backup_execution WHERE id = ?`, id))
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return FullBackupExecution{}, ErrNotFound
		}
		return FullBackupExecution{}, err
	}
	return e, nil
}

// FullBackupExecutions returns paginated full-site backup executions newest-first.
func (s *Store) FullBackupExecutions(ctx context.Context, limit, offset int) ([]FullBackupExecution, int, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM full_backup_execution`).Scan(&total); err != nil {
		return nil, 0, err
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, status, archive, local_path, s3_key, size_bytes, duration_ms,
		       local_available, s3_available, include_db, include_secrets, include_mail, include_volumes,
		       manifest_json, error_message, started_at, finished_at
		FROM full_backup_execution
		ORDER BY started_at DESC, id DESC
		LIMIT ? OFFSET ?`, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	out := make([]FullBackupExecution, 0)
	for rows.Next() {
		e, err := scanFullBackupExecution(rows)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, e)
	}
	return out, total, rows.Err()
}

// DeleteFullBackupExecution deletes a full-site backup record by ID.
func (s *Store) DeleteFullBackupExecution(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM full_backup_execution WHERE id = ?`, id)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RestoreFrom atomically replaces panel database tables from a validated SQLite snapshot file,
// preserving full_backup_execution history so pre-restore safety records remain visible.
func (s *Store) RestoreFrom(ctx context.Context, srcPath string) error {
	// Validate and bring source database up to current schema version first.
	dsn := url.URL{Scheme: "file", Path: srcPath, RawQuery: url.Values{
		"_pragma": {"busy_timeout(5000)", "foreign_keys(OFF)"},
	}.Encode()}
	srcDB, err := sql.Open("sqlite", dsn.String())
	if err != nil {
		return fmt.Errorf("open restore source: %w", err)
	}
	var integrity string
	if err := srcDB.QueryRowContext(ctx, `PRAGMA integrity_check`).Scan(&integrity); err != nil {
		srcDB.Close()
		return fmt.Errorf("integrity check: %w", err)
	}
	if integrity != "ok" {
		srcDB.Close()
		return fmt.Errorf("integrity check failed: %s", integrity)
	}
	if err := migrate(srcDB); err != nil {
		srcDB.Close()
		return fmt.Errorf("migrate restore source: %w", err)
	}
	srcDB.Close()

	conn, err := s.db.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, `PRAGMA foreign_keys = OFF`); err != nil {
		return err
	}
	defer func() {
		_, _ = conn.ExecContext(context.Background(), `PRAGMA foreign_keys = ON`)
	}()

	if _, err := conn.ExecContext(ctx, `ATTACH DATABASE ? AS restore_src`, srcPath); err != nil {
		return fmt.Errorf("attach restore source: %w", err)
	}
	defer func() {
		_, _ = conn.ExecContext(context.Background(), `DETACH DATABASE restore_src`)
	}()

	// Discover tables present in both main and restore_src.
	rows, err := conn.QueryContext(ctx, `
		SELECT m.name FROM main.sqlite_master m
		INNER JOIN restore_src.sqlite_master r ON r.name = m.name AND r.type = 'table'
		WHERE m.type = 'table'
		  AND m.name NOT LIKE 'sqlite_%'
		  AND m.name != 'schema_version'
		  AND m.name != 'full_backup_execution'`)
	if err != nil {
		return err
	}
	var tables []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		tables = append(tables, name)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	for _, tbl := range tables {
		q := quoteIdent(tbl)
		if _, err := tx.ExecContext(ctx, fmt.Sprintf(`DELETE FROM main.%s`, q)); err != nil {
			return fmt.Errorf("clear table %s: %w", tbl, err)
		}
	}
	for _, tbl := range tables {
		q := quoteIdent(tbl)
		if tbl == "domain_route" || tbl == "notification_delivery" {
			// Clear rows potentially side-effected by AFTER INSERT triggers (e.g. initial_domain).
			if _, err := tx.ExecContext(ctx, fmt.Sprintf(`DELETE FROM main.%s`, q)); err != nil {
				return fmt.Errorf("reset table %s: %w", tbl, err)
			}
		}
		if _, err := tx.ExecContext(ctx, fmt.Sprintf(`INSERT OR REPLACE INTO main.%s SELECT * FROM restore_src.%s`, q, q)); err != nil {
			return fmt.Errorf("copy table %s: %w", tbl, err)
		}
	}
	return tx.Commit()
}

func quoteIdent(name string) string {
	return `"` + strings.ReplaceAll(name, `"`, `""`) + `"`
}
