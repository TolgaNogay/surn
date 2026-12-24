CREATE TABLE IF NOT EXISTS full_backup_execution (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  status TEXT NOT NULL,
  archive TEXT NOT NULL,
  local_path TEXT NOT NULL DEFAULT '',
  s3_key TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  local_available INTEGER NOT NULL DEFAULT 0,
  s3_available INTEGER NOT NULL DEFAULT 0,
  include_db INTEGER NOT NULL DEFAULT 1,
  include_secrets INTEGER NOT NULL DEFAULT 1,
  include_mail INTEGER NOT NULL DEFAULT 0,
  include_volumes INTEGER NOT NULL DEFAULT 0,
  manifest_json TEXT NOT NULL DEFAULT '{}',
  error_message TEXT NOT NULL DEFAULT '',
  started_at INTEGER NOT NULL,
  finished_at INTEGER NOT NULL DEFAULT 0
);
