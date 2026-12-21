-- Additional remote servers managed alongside the local panel host.
CREATE TABLE remote_server (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT NOT NULL UNIQUE,
    description       TEXT NOT NULL DEFAULT '',
    provider          TEXT NOT NULL DEFAULT 'manual',
    sealed_address    BLOB NOT NULL,
    ssh_key_id        INTEGER NOT NULL DEFAULT 0,
    ssh_user          TEXT NOT NULL DEFAULT 'root',
    ssh_port          INTEGER NOT NULL DEFAULT 22,
    timeout_sec       INTEGER NOT NULL DEFAULT 10,
    timezone          TEXT NOT NULL DEFAULT 'UTC',
    wildcard_domain   TEXT NOT NULL DEFAULT '',
    image_scanning    INTEGER NOT NULL DEFAULT 0,
    reachable         INTEGER NOT NULL DEFAULT 0,
    last_validated_at INTEGER NOT NULL DEFAULT 0,
    created_at        INTEGER NOT NULL,
    updated_at        INTEGER NOT NULL DEFAULT 0
) STRICT;
