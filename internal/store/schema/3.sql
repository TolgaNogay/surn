-- The profile photo, NULL when there is none. The id changes with every photo.
ALTER TABLE admin ADD COLUMN avatar BLOB;
ALTER TABLE admin ADD COLUMN avatar_id TEXT NOT NULL DEFAULT '';
