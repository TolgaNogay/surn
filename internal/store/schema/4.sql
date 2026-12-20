-- AUTOINCREMENT never gives an id out twice. Containers and volumes will be named
-- after ids, and a new app must not find the data of a deleted one.
CREATE TABLE project (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	name        TEXT    NOT NULL UNIQUE,
	description TEXT    NOT NULL,
	created_at  INTEGER NOT NULL
) STRICT;

CREATE TABLE environment (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	project_id INTEGER NOT NULL REFERENCES project ON DELETE CASCADE,
	name       TEXT    NOT NULL,
	UNIQUE (project_id, name)
) STRICT;

-- RESTRICT: an app has to be removed by itself, as that also stops what is running.
CREATE TABLE app (
	id             INTEGER PRIMARY KEY AUTOINCREMENT,
	environment_id INTEGER NOT NULL REFERENCES environment ON DELETE RESTRICT,
	name           TEXT    NOT NULL,
	repo           TEXT    NOT NULL,
	branch         TEXT    NOT NULL,
	domain         TEXT    NOT NULL,
	port           INTEGER NOT NULL,
	UNIQUE (environment_id, name)
) STRICT;

CREATE UNIQUE INDEX app_domain ON app (domain) WHERE domain <> '';
