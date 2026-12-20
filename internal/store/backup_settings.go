package store

import (
	"context"
	"crypto/rand"
	"database/sql"
	"errors"
	"time"
)

// BackupSettings stores the singleton panel database backup, S3, and retention settings.
type BackupSettings struct {
	InstanceUUID         string
	Enabled              bool
	Frequency            string
	Timezone             string
	TimeoutSec           int
	MissingAlertAfterSec int
	S3Enabled            bool
	S3Endpoint           string
	S3Region             string
	S3Bucket             string
	S3Prefix             string
	S3AccessKey          string
	SealedS3Secret       []byte
	S3ForcePathStyle     bool
	S3Validated          bool
	S3ValidatedAt        int64
	LocalBackupsToKeep   int
	LocalDaysToKeep      int
	LocalMaxStorageGB    int
	S3BackupsToKeep      int
	S3DaysToKeep         int
	S3MaxStorageGB       int
	BackupBeforeUpdate   bool
	UpdatedAt            int64
}

// BackupExecution records one database backup execution and where the archive is stored.
type BackupExecution struct {
	ID             int64  `json:"id"`
	Status         string `json:"status"`
	DatabaseName   string `json:"databaseName"`
	Archive        string `json:"archive"`
	LocalPath      string `json:"-"`
	S3Key          string `json:"-"`
	SizeBytes      int64  `json:"sizeBytes"`
	DurationMs     int64  `json:"durationMs"`
	LocalAvailable bool   `json:"localAvailable"`
	S3Available    bool   `json:"s3Available"`
	ErrorMessage   string `json:"errorMessage"`
	StartedAt      int64  `json:"startedAt"`
	FinishedAt     int64  `json:"finishedAt"`
}

func randomInstanceID() (string, error) {
	const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789"
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	for i := range raw {
		raw[i] = alphabet[int(raw[i])%len(alphabet)]
	}
	return string(raw), nil
}

// BackupSettings reads the singleton backup settings, generating a persistent instance UUID on first access.
func (s *Store) BackupSettings(ctx context.Context) (BackupSettings, error) {
	var out BackupSettings
	var enabled, s3Enabled, s3PathStyle, s3Validated, beforeUpdate int
	err := s.db.QueryRowContext(ctx, `
		SELECT instance_uuid, enabled, frequency, timezone, timeout_sec, missing_alert_after_sec,
		       s3_enabled, s3_endpoint, s3_region, s3_bucket, s3_prefix, s3_access_key,
		       sealed_s3_secret, s3_force_path_style, s3_validated, s3_validated_at,
		       local_backups_to_keep, local_days_to_keep, local_max_storage_gb,
		       s3_backups_to_keep, s3_days_to_keep, s3_max_storage_gb,
		       backup_before_update, updated_at
		FROM backup_settings
		WHERE id = 1`,
	).Scan(
		&out.InstanceUUID, &enabled, &out.Frequency, &out.Timezone, &out.TimeoutSec, &out.MissingAlertAfterSec,
		&s3Enabled, &out.S3Endpoint, &out.S3Region, &out.S3Bucket, &out.S3Prefix, &out.S3AccessKey,
		&out.SealedS3Secret, &s3PathStyle, &s3Validated, &out.S3ValidatedAt,
		&out.LocalBackupsToKeep, &out.LocalDaysToKeep, &out.LocalMaxStorageGB,
		&out.S3BackupsToKeep, &out.S3DaysToKeep, &out.S3MaxStorageGB,
		&beforeUpdate, &out.UpdatedAt,
	)
	if err != nil {
		return BackupSettings{}, err
	}
	out.Enabled = enabled != 0
	out.S3Enabled = s3Enabled != 0
	out.S3ForcePathStyle = s3PathStyle != 0
	out.S3Validated = s3Validated != 0
	out.BackupBeforeUpdate = beforeUpdate != 0
	if out.InstanceUUID == "" {
		id, err := randomInstanceID()
		if err != nil {
			return BackupSettings{}, err
		}
		if _, err := s.db.ExecContext(ctx, `UPDATE backup_settings SET instance_uuid = ? WHERE id = 1 AND instance_uuid = ''`, id); err != nil {
			return BackupSettings{}, err
		}
		_ = s.db.QueryRowContext(ctx, `SELECT instance_uuid FROM backup_settings WHERE id = 1`).Scan(&out.InstanceUUID)
	}
	return out, nil
}

// SaveBackupSettings updates the singleton backup settings.
func (s *Store) SaveBackupSettings(ctx context.Context, in BackupSettings, now time.Time) (BackupSettings, error) {
	ts := now.Unix()
	if in.InstanceUUID == "" {
		cur, err := s.BackupSettings(ctx)
		if err != nil {
			return BackupSettings{}, err
		}
		in.InstanceUUID = cur.InstanceUUID
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE backup_settings
		SET instance_uuid = ?, enabled = ?, frequency = ?, timezone = ?, timeout_sec = ?, missing_alert_after_sec = ?,
		    s3_enabled = ?, s3_endpoint = ?, s3_region = ?, s3_bucket = ?, s3_prefix = ?, s3_access_key = ?,
		    sealed_s3_secret = ?, s3_force_path_style = ?, s3_validated = ?, s3_validated_at = ?,
		    local_backups_to_keep = ?, local_days_to_keep = ?, local_max_storage_gb = ?,
		    s3_backups_to_keep = ?, s3_days_to_keep = ?, s3_max_storage_gb = ?,
		    backup_before_update = ?, updated_at = ?
		WHERE id = 1`,
		in.InstanceUUID, boolInt(in.Enabled), in.Frequency, in.Timezone, in.TimeoutSec, in.MissingAlertAfterSec,
		boolInt(in.S3Enabled), in.S3Endpoint, in.S3Region, in.S3Bucket, in.S3Prefix, in.S3AccessKey,
		in.SealedS3Secret, boolInt(in.S3ForcePathStyle), boolInt(in.S3Validated), in.S3ValidatedAt,
		in.LocalBackupsToKeep, in.LocalDaysToKeep, in.LocalMaxStorageGB,
		in.S3BackupsToKeep, in.S3DaysToKeep, in.S3MaxStorageGB,
		boolInt(in.BackupBeforeUpdate), ts,
	)
	if err != nil {
		return BackupSettings{}, err
	}
	return s.BackupSettings(ctx)
}

// VacuumInto writes an atomic hot snapshot of the SQLite database to destPath.
func (s *Store) VacuumInto(ctx context.Context, destPath string) error {
	_, err := s.db.ExecContext(ctx, `VACUUM INTO ?`, destPath)
	return err
}

// CreateBackupExecution inserts a new backup execution record and returns its ID.
func (s *Store) CreateBackupExecution(ctx context.Context, in BackupExecution) (int64, error) {
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO backup_execution (
			status, database_name, archive, local_path, s3_key,
			size_bytes, duration_ms, local_available, s3_available, error_message, started_at, finished_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		in.Status, in.DatabaseName, in.Archive, in.LocalPath, in.S3Key,
		in.SizeBytes, in.DurationMs, boolInt(in.LocalAvailable), boolInt(in.S3Available),
		in.ErrorMessage, in.StartedAt, in.FinishedAt,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// FinishBackupExecution updates an execution record with its final status and artifact metadata.
func (s *Store) FinishBackupExecution(ctx context.Context, id int64, status string, sizeBytes, durationMs int64, localAvail, s3Avail bool, s3Key, errMsg string, finishedAt time.Time) error {
	res, err := s.db.ExecContext(ctx, `
		UPDATE backup_execution
		SET status = ?, size_bytes = ?, duration_ms = ?, local_available = ?, s3_available = ?,
		    s3_key = ?, error_message = ?, finished_at = ?
		WHERE id = ?`,
		status, sizeBytes, durationMs, boolInt(localAvail), boolInt(s3Avail), s3Key, errMsg, finishedAt.Unix(), id,
	)
	return requireRow(res, err, ErrNotFound)
}

// BackupExecution returns a single backup execution by ID.
func (s *Store) BackupExecution(ctx context.Context, id int64) (BackupExecution, error) {
	var out BackupExecution
	var localAvail, s3Avail int
	err := s.db.QueryRowContext(ctx, `
		SELECT id, status, database_name, archive, local_path, s3_key,
		       size_bytes, duration_ms, local_available, s3_available, error_message, started_at, finished_at
		FROM backup_execution
		WHERE id = ?`, id,
	).Scan(
		&out.ID, &out.Status, &out.DatabaseName, &out.Archive, &out.LocalPath, &out.S3Key,
		&out.SizeBytes, &out.DurationMs, &localAvail, &s3Avail, &out.ErrorMessage, &out.StartedAt, &out.FinishedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return BackupExecution{}, ErrNotFound
	}
	out.LocalAvailable = localAvail != 0
	out.S3Available = s3Avail != 0
	return out, err
}

// BackupExecutions returns paginated backup executions ordered newest first along with total count.
func (s *Store) BackupExecutions(ctx context.Context, limit, offset int) ([]BackupExecution, int, error) {
	if limit <= 0 {
		limit = 10
	}
	if offset < 0 {
		offset = 0
	}
	var total int
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM backup_execution`).Scan(&total); err != nil {
		return nil, 0, err
	}
	out := make([]BackupExecution, 0)
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var item BackupExecution
		var localAvail, s3Avail int
		if err := rows.Scan(
			&item.ID, &item.Status, &item.DatabaseName, &item.Archive, &item.LocalPath, &item.S3Key,
			&item.SizeBytes, &item.DurationMs, &localAvail, &s3Avail, &item.ErrorMessage, &item.StartedAt, &item.FinishedAt,
		); err != nil {
			return err
		}
		item.LocalAvailable = localAvail != 0
		item.S3Available = s3Avail != 0
		out = append(out, item)
		return nil
	}, `
		SELECT id, status, database_name, archive, local_path, s3_key,
		       size_bytes, duration_ms, local_available, s3_available, error_message, started_at, finished_at
		FROM backup_execution
		ORDER BY started_at DESC, id DESC
		LIMIT ? OFFSET ?`, limit, offset)
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// ActiveBackupExecutions lists executions that still have a local or S3 artifact, ordered newest first.
func (s *Store) ActiveBackupExecutions(ctx context.Context) ([]BackupExecution, error) {
	var out []BackupExecution
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var item BackupExecution
		var localAvail, s3Avail int
		if err := rows.Scan(
			&item.ID, &item.Status, &item.DatabaseName, &item.Archive, &item.LocalPath, &item.S3Key,
			&item.SizeBytes, &item.DurationMs, &localAvail, &s3Avail, &item.ErrorMessage, &item.StartedAt, &item.FinishedAt,
		); err != nil {
			return err
		}
		item.LocalAvailable = localAvail != 0
		item.S3Available = s3Avail != 0
		out = append(out, item)
		return nil
	}, `
		SELECT id, status, database_name, archive, local_path, s3_key,
		       size_bytes, duration_ms, local_available, s3_available, error_message, started_at, finished_at
		FROM backup_execution
		WHERE local_available = 1 OR s3_available = 1
		ORDER BY started_at DESC, id DESC`)
	return out, err
}

// UpdateExecutionAvailability updates artifact presence and marks status as deleted if no artifacts remain.
func (s *Store) UpdateExecutionAvailability(ctx context.Context, id int64, localAvail, s3Avail bool) error {
	statusSQL := `status`
	if !localAvail && !s3Avail {
		statusSQL = `'deleted'`
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE backup_execution
		SET local_available = ?,
		    s3_available = ?,
		    local_path = CASE WHEN ? = 0 THEN '' ELSE local_path END,
		    s3_key = CASE WHEN ? = 0 THEN '' ELSE s3_key END,
		    status = `+statusSQL+`
		WHERE id = ?`,
		boolInt(localAvail), boolInt(s3Avail), boolInt(localAvail), boolInt(s3Avail), id,
	)
	return requireRow(res, err, ErrNotFound)
}

// MarkBackupDeleted clears local/S3 availability flags and marks an execution as deleted.
func (s *Store) MarkBackupDeleted(ctx context.Context, id int64) error {
	return s.UpdateExecutionAvailability(ctx, id, false, false)
}

// CleanFailedBackups removes execution rows whose status is failed.
func (s *Store) CleanFailedBackups(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM backup_execution WHERE status = 'failed'`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// CleanDeletedBackups removes execution rows whose status is deleted.
func (s *Store) CleanDeletedBackups(ctx context.Context) (int64, error) {
	res, err := s.db.ExecContext(ctx, `DELETE FROM backup_execution WHERE status = 'deleted'`)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}
