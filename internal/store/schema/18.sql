CREATE TABLE auth_settings (
	id                        INTEGER PRIMARY KEY CHECK (id = 1),
	disable_password_on_oauth INTEGER NOT NULL DEFAULT 0,
	updated_at                INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE oauth_provider (
	provider         TEXT    PRIMARY KEY,
	enabled          INTEGER NOT NULL DEFAULT 0,
	client_id        TEXT    NOT NULL DEFAULT '',
	sealed_secret    BLOB    NOT NULL DEFAULT x'',
	extra_url        TEXT    NOT NULL DEFAULT '',
	scopes           TEXT    NOT NULL DEFAULT '',
	clock_skew       INTEGER NOT NULL DEFAULT 60,
	button_label     TEXT    NOT NULL DEFAULT '',
	allow_create     INTEGER NOT NULL DEFAULT 1,
	use_pkce         INTEGER NOT NULL DEFAULT 1,
	require_verified INTEGER NOT NULL DEFAULT 1,
	auto_join        INTEGER NOT NULL DEFAULT 0,
	updated_at       INTEGER NOT NULL DEFAULT 0
) STRICT;
