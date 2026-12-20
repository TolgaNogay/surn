CREATE TABLE scanning_settings (
	id            INTEGER PRIMARY KEY CHECK (id = 1),
	block_deploys TEXT    NOT NULL DEFAULT 'off',
	on_error      TEXT    NOT NULL DEFAULT 'deploy',
	count_medium  TEXT    NOT NULL DEFAULT 'no',
	updated_at    INTEGER NOT NULL DEFAULT 0
) STRICT;
