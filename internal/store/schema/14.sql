CREATE TABLE instance_settings (
	id          INTEGER PRIMARY KEY CHECK (id = 1),
	panel_url   TEXT    NOT NULL DEFAULT '',
	name        TEXT    NOT NULL DEFAULT 'Surn',
	timezone    TEXT    NOT NULL DEFAULT 'UTC',
	public_ipv4 TEXT    NOT NULL DEFAULT '',
	public_ipv6 TEXT    NOT NULL DEFAULT '',
	updated_at  INTEGER NOT NULL DEFAULT 0
) STRICT;
