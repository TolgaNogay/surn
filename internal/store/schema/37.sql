CREATE TABLE IF NOT EXISTS mail_service (
    id                  INTEGER PRIMARY KEY CHECK (id = 1),
    enabled             INTEGER NOT NULL DEFAULT 0,
    hostname            TEXT NOT NULL DEFAULT '',
    admin_pass_sealed   BLOB,
    roundcube_enabled   INTEGER NOT NULL DEFAULT 0,
    roundcube_domain    TEXT NOT NULL DEFAULT '',
    updated_at          INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT OR IGNORE INTO mail_service (id) VALUES (1);

CREATE TABLE IF NOT EXISTS mail_domain (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    domain              TEXT NOT NULL UNIQUE,
    dkim_selector       TEXT NOT NULL DEFAULT 'surn',
    dkim_public_key     TEXT NOT NULL,
    dkim_private_sealed BLOB NOT NULL,
    dns_verified        INTEGER NOT NULL DEFAULT 0,
    created_at          INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS mail_mailbox (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    domain_id   INTEGER NOT NULL REFERENCES mail_domain(id) ON DELETE CASCADE,
    local_part  TEXT NOT NULL,
    email       TEXT NOT NULL UNIQUE,
    full_name   TEXT NOT NULL,
    quota_mb    INTEGER NOT NULL DEFAULT 1024,
    created_at  INTEGER NOT NULL
) STRICT;
