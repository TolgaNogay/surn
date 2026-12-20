ALTER TABLE app ADD COLUMN health_path TEXT NOT NULL DEFAULT '/';
ALTER TABLE app ADD COLUMN health_timeout INTEGER NOT NULL DEFAULT 60;
ALTER TABLE app ADD COLUMN memory_mb INTEGER NOT NULL DEFAULT 0;
ALTER TABLE app ADD COLUMN cpus REAL NOT NULL DEFAULT 0;
ALTER TABLE app ADD COLUMN pids_limit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE app ADD COLUMN ssh_key_id INTEGER NOT NULL DEFAULT 0;

CREATE TABLE app_volume (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	app_id     INTEGER NOT NULL REFERENCES app(id) ON DELETE CASCADE,
	name       TEXT    NOT NULL,
	mount_path TEXT    NOT NULL,
	created_at INTEGER NOT NULL,
	UNIQUE (app_id, name),
	UNIQUE (app_id, mount_path)
) STRICT;

CREATE TABLE shared_variable (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	scope      TEXT    NOT NULL CHECK (scope IN ('global', 'project')),
	project_id INTEGER NOT NULL DEFAULT 0,
	name       TEXT    NOT NULL,
	sealed     BLOB    NOT NULL,
	buildtime  INTEGER NOT NULL DEFAULT 0,
	runtime    INTEGER NOT NULL DEFAULT 1,
	literal    INTEGER NOT NULL DEFAULT 0,
	UNIQUE (scope, project_id, name)
) STRICT;

CREATE TABLE ssh_key (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	name        TEXT    NOT NULL UNIQUE,
	public_key  TEXT    NOT NULL,
	fingerprint TEXT    NOT NULL,
	sealed_key  BLOB    NOT NULL,
	created_at  INTEGER NOT NULL
) STRICT;

ALTER TABLE session ADD COLUMN session_id TEXT NOT NULL DEFAULT '';
ALTER TABLE session ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE session ADD COLUMN last_seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE session ADD COLUMN ip TEXT NOT NULL DEFAULT '';
ALTER TABLE session ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';
UPDATE session SET session_id = lower(hex(randomblob(8))) WHERE session_id = '';
CREATE UNIQUE INDEX session_uid ON session (session_id) WHERE session_id <> '';

CREATE TABLE audit_log (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	created_at INTEGER NOT NULL,
	action     TEXT    NOT NULL,
	target     TEXT    NOT NULL DEFAULT '',
	ip         TEXT    NOT NULL DEFAULT '',
	detail     TEXT    NOT NULL DEFAULT ''
) STRICT;
CREATE INDEX audit_log_created ON audit_log (created_at DESC);
