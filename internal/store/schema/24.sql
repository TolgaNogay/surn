CREATE TABLE server_settings (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    name              TEXT NOT NULL DEFAULT 'localhost',
    description       TEXT NOT NULL DEFAULT 'This is the server where Surn is running on.',
    sealed_address    BLOB,
    ssh_user          TEXT NOT NULL DEFAULT 'root',
    ssh_port          INTEGER NOT NULL DEFAULT 22,
    timeout_sec       INTEGER NOT NULL DEFAULT 10,
    timezone          TEXT NOT NULL DEFAULT 'UTC',
    wildcard_domain   TEXT NOT NULL DEFAULT '',
    reachable         INTEGER NOT NULL DEFAULT 1,
    last_validated_at INTEGER NOT NULL DEFAULT 0,
    updated_at        INTEGER NOT NULL DEFAULT 0
);

INSERT INTO server_settings (id) VALUES (1);
