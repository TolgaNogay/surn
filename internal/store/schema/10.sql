ALTER TABLE notification_delivery ADD COLUMN finished INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notification_delivery ADD COLUMN provider TEXT NOT NULL DEFAULT '';
ALTER TABLE notification_delivery ADD COLUMN recipients BLOB;
