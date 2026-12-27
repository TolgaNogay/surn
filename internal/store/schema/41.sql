CREATE TABLE IF NOT EXISTS git_connection (
    provider TEXT PRIMARY KEY CHECK(provider IN ('gitlab','gitea')),
    origin TEXT NOT NULL UNIQUE,
    account TEXT NOT NULL,
    sealed_token BLOB NOT NULL
) STRICT;
