CREATE TABLE backup_settings (
    id                      INTEGER PRIMARY KEY CHECK (id = 1),
    instance_uuid           TEXT NOT NULL DEFAULT '',
    enabled                 INTEGER NOT NULL DEFAULT 1,
    frequency               TEXT NOT NULL DEFAULT '0 0 * * *',
    timezone                TEXT NOT NULL DEFAULT 'UTC',
    timeout_sec             INTEGER NOT NULL DEFAULT 3600,
    missing_alert_after_sec INTEGER NOT NULL DEFAULT 0,
    s3_enabled              INTEGER NOT NULL DEFAULT 0,
    s3_endpoint             TEXT NOT NULL DEFAULT '',
    s3_region               TEXT NOT NULL DEFAULT 'us-east-1',
    s3_bucket               TEXT NOT NULL DEFAULT '',
    s3_prefix               TEXT NOT NULL DEFAULT '',
    s3_access_key           TEXT NOT NULL DEFAULT '',
    sealed_s3_secret        BLOB,
    s3_force_path_style     INTEGER NOT NULL DEFAULT 1,
    s3_validated            INTEGER NOT NULL DEFAULT 0,
    s3_validated_at         INTEGER NOT NULL DEFAULT 0,
    local_backups_to_keep   INTEGER NOT NULL DEFAULT 0,
    local_days_to_keep      INTEGER NOT NULL DEFAULT 0,
    local_max_storage_gb    INTEGER NOT NULL DEFAULT 0,
    s3_backups_to_keep      INTEGER NOT NULL DEFAULT 0,
    s3_days_to_keep         INTEGER NOT NULL DEFAULT 0,
    s3_max_storage_gb       INTEGER NOT NULL DEFAULT 0,
    backup_before_update    INTEGER NOT NULL DEFAULT 1,
    updated_at              INTEGER NOT NULL DEFAULT 0
);

INSERT INTO backup_settings (id) VALUES (1);

CREATE TABLE backup_execution (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    status          TEXT NOT NULL,
    database_name   TEXT NOT NULL DEFAULT 'surn',
    archive         TEXT NOT NULL,
    local_path      TEXT NOT NULL DEFAULT '',
    s3_key          TEXT NOT NULL DEFAULT '',
    size_bytes      INTEGER NOT NULL DEFAULT 0,
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    local_available INTEGER NOT NULL DEFAULT 0,
    s3_available    INTEGER NOT NULL DEFAULT 0,
    error_message   TEXT NOT NULL DEFAULT '',
    started_at      INTEGER NOT NULL,
    finished_at     INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_backup_execution_started ON backup_execution(started_at DESC, id DESC);
