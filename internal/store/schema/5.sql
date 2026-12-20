-- Names everything this panel makes in Docker, so that two panels on one
-- machine never touch each other's containers.
CREATE TABLE instance (id TEXT NOT NULL) STRICT;
INSERT INTO instance VALUES (lower(hex(randomblob(3))));

CREATE TABLE deployment (
	id             INTEGER PRIMARY KEY AUTOINCREMENT,
	app_id         INTEGER NOT NULL REFERENCES app ON DELETE CASCADE,
	status         TEXT    NOT NULL CHECK (status IN ('queued', 'building', 'starting', 'live', 'failed', 'cancelled', 'superseded')),
	commit_hash    TEXT    NOT NULL DEFAULT '',
	commit_message TEXT    NOT NULL DEFAULT '',
	port           INTEGER NOT NULL DEFAULT 0, -- copied from the app, so later changes do not misroute what runs
	problem        TEXT    NOT NULL DEFAULT '', -- why it failed, see internal/problem
	created_at     INTEGER NOT NULL,
	finished_at    INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE INDEX deployment_app ON deployment (app_id);
CREATE UNIQUE INDEX deployment_live ON deployment (app_id) WHERE status = 'live';
