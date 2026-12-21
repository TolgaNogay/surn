-- Team workspace settings, members, and invitations.
CREATE TABLE team (
    id                INTEGER PRIMARY KEY CHECK (id = 1),
    name              TEXT NOT NULL DEFAULT 'Root Team',
    description       TEXT NOT NULL DEFAULT 'The root team',
    avatar            BLOB,
    avatar_id         TEXT NOT NULL DEFAULT '',
    mcp_enabled       INTEGER NOT NULL DEFAULT 1,
    build_fallback    TEXT NOT NULL DEFAULT 'deployment',
    two_factor_policy TEXT NOT NULL DEFAULT 'optional',
    scan_new_servers  INTEGER NOT NULL DEFAULT 0,
    scan_block_policy TEXT NOT NULL DEFAULT 'default',
    scan_fail_policy  TEXT NOT NULL DEFAULT 'default',
    scan_count_medium TEXT NOT NULL DEFAULT 'default',
    updated_at        INTEGER NOT NULL DEFAULT 0
) STRICT;

INSERT INTO team (id) VALUES (1);

CREATE TABLE team_member (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL UNIQUE,
    role       TEXT NOT NULL DEFAULT 'member',
    two_factor INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE team_invite (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT 'member',
    scopes     TEXT NOT NULL DEFAULT 'team:read',
    token      TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
) STRICT;
