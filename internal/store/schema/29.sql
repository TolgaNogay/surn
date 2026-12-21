CREATE TABLE github_integration (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    account         TEXT NOT NULL DEFAULT '',
    api_url         TEXT NOT NULL DEFAULT 'https://api.github.com',
    app_id          TEXT NOT NULL DEFAULT '',
    installation_id TEXT NOT NULL DEFAULT '',
    client_id       TEXT NOT NULL DEFAULT '',
    sealed_token    BLOB NOT NULL,
    webhook_secret  BLOB,
    last_checked_at INTEGER NOT NULL DEFAULT 0,
    last_status     TEXT NOT NULL DEFAULT '',
    created_at      INTEGER NOT NULL
);

CREATE TABLE storage_integration (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    name             TEXT NOT NULL,
    provider         TEXT NOT NULL DEFAULT 's3',
    endpoint         TEXT NOT NULL,
    region           TEXT NOT NULL DEFAULT 'us-east-1',
    bucket           TEXT NOT NULL,
    prefix           TEXT NOT NULL DEFAULT '',
    access_key       TEXT NOT NULL,
    sealed_secret    BLOB NOT NULL,
    force_path_style INTEGER NOT NULL DEFAULT 0,
    validated        INTEGER NOT NULL DEFAULT 0,
    validated_at     INTEGER NOT NULL DEFAULT 0,
    created_at       INTEGER NOT NULL
);

CREATE TABLE tag (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE,
    color      TEXT NOT NULL DEFAULT 'slate',
    created_at INTEGER NOT NULL
);

CREATE TABLE resource_tag (
    tag_id        INTEGER NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
    resource_type TEXT NOT NULL,
    resource_id   INTEGER NOT NULL,
    PRIMARY KEY (tag_id, resource_type, resource_id)
);
