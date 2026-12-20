ALTER TABLE deployment ADD COLUMN target_commit TEXT NOT NULL DEFAULT '';
ALTER TABLE deployment ADD COLUMN rollback_from INTEGER NOT NULL DEFAULT 0;

CREATE TABLE app_webhook (
	app_id            INTEGER PRIMARY KEY REFERENCES app(id) ON DELETE CASCADE,
	enabled           INTEGER NOT NULL DEFAULT 0,
	token             TEXT    NOT NULL UNIQUE,
	sealed_secret     BLOB    NOT NULL,
	branch_filter     TEXT    NOT NULL DEFAULT '',
	last_triggered_at INTEGER NOT NULL DEFAULT 0,
	last_status       TEXT    NOT NULL DEFAULT '',
	last_event        TEXT    NOT NULL DEFAULT ''
) STRICT;
