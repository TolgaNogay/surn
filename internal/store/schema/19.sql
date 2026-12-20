CREATE TABLE email_settings (
	id                 INTEGER PRIMARY KEY CHECK (id = 1),
	delivery_mode      TEXT    NOT NULL DEFAULT 'none',
	from_name          TEXT    NOT NULL DEFAULT 'Surn',
	from_address       TEXT    NOT NULL DEFAULT '',
	notif_from_name    TEXT    NOT NULL DEFAULT '',
	notif_from_address TEXT    NOT NULL DEFAULT '',
	sealed_resend_key  BLOB    NOT NULL DEFAULT x'',
	active_smtp_id     INTEGER NOT NULL DEFAULT 1,
	updated_at         INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE smtp_server (
	id              INTEGER PRIMARY KEY AUTOINCREMENT,
	name            TEXT    NOT NULL UNIQUE,
	host            TEXT    NOT NULL DEFAULT '',
	port            INTEGER NOT NULL DEFAULT 587,
	encryption      TEXT    NOT NULL DEFAULT 'starttls',
	username        TEXT    NOT NULL DEFAULT '',
	sealed_password BLOB    NOT NULL DEFAULT x'',
	timeout_sec     INTEGER NOT NULL DEFAULT 30,
	ehlo_domain     TEXT    NOT NULL DEFAULT '',
	updated_at      INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO smtp_server (id, name, port, encryption, timeout_sec, updated_at)
VALUES (1, 'Default', 587, 'starttls', 30, 0);
