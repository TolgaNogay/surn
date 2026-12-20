-- Two-factor login. The secret is encrypted, and NULL while two-factor login is off.
ALTER TABLE admin ADD COLUMN totp_secret BLOB;
-- The time step of the last accepted code, so that no code works twice.
ALTER TABLE admin ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0;

CREATE TABLE recovery_code (
	code_hash BLOB PRIMARY KEY
) STRICT;
