-- The id check lets the database itself guarantee a single admin.
CREATE TABLE admin (
	id            INTEGER PRIMARY KEY CHECK (id = 1),
	full_name     TEXT    NOT NULL,
	username      TEXT    NOT NULL,
	email         TEXT    NOT NULL,
	password_hash TEXT    NOT NULL,
	created_at    INTEGER NOT NULL
) STRICT;

CREATE TABLE session (
	token_hash BLOB    PRIMARY KEY,
	expires_at INTEGER NOT NULL
) STRICT;
