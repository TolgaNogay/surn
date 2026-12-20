CREATE TABLE variable_settings (
	app_id           INTEGER PRIMARY KEY REFERENCES app(id) ON DELETE CASCADE,
	var_order        TEXT    NOT NULL DEFAULT 'name' CHECK (var_order IN ('created', 'name')),
	build_secrets    TEXT    NOT NULL DEFAULT 'args' CHECK (build_secrets IN ('args', 'secrets')),
	include_defaults INTEGER NOT NULL DEFAULT 0,
	log_values       TEXT    NOT NULL DEFAULT 'hide' CHECK (log_values IN ('hide', 'show'))
) STRICT;

ALTER TABLE variable ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE variable ADD COLUMN buildtime INTEGER NOT NULL DEFAULT 0;
ALTER TABLE variable ADD COLUMN runtime INTEGER NOT NULL DEFAULT 1;
ALTER TABLE variable ADD COLUMN literal INTEGER NOT NULL DEFAULT 0;

UPDATE variable SET position = (
	SELECT COUNT(*) FROM variable v2
	WHERE v2.app_id = variable.app_id AND v2.name <= variable.name
);
