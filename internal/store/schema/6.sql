ALTER TABLE app ADD COLUMN description TEXT NOT NULL DEFAULT '';

-- What an app gets as environment variables. Values are sealed with the key file.
CREATE TABLE variable (
	app_id INTEGER NOT NULL REFERENCES app ON DELETE CASCADE,
	name   TEXT    NOT NULL,
	sealed BLOB    NOT NULL,
	PRIMARY KEY (app_id, name)
) STRICT, WITHOUT ROWID;
