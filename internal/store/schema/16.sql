CREATE TABLE update_settings (
	id                INTEGER PRIMARY KEY CHECK (id = 1),
	channel           TEXT    NOT NULL DEFAULT 'stable',
	check_frequency   TEXT    NOT NULL DEFAULT '0 * * * *',
	docker_registry   TEXT    NOT NULL DEFAULT 'dockerhub',
	automatic_updates TEXT    NOT NULL DEFAULT 'enabled',
	update_frequency  TEXT    NOT NULL DEFAULT '18 0 * * *',
	last_checked_at   INTEGER NOT NULL DEFAULT 0,
	latest_version    TEXT    NOT NULL DEFAULT '',
	updated_at        INTEGER NOT NULL DEFAULT 0
) STRICT;
