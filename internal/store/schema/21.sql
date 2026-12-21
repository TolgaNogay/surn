CREATE TABLE feedback (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 kind TEXT NOT NULL CHECK(kind IN ('bug','idea','question')),
 title TEXT NOT NULL,
 message TEXT NOT NULL,
 page TEXT NOT NULL DEFAULT '',
 created INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
