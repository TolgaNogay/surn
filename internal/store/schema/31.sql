CREATE TABLE app_backup (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    app_id INTEGER NOT NULL REFERENCES app(id) ON DELETE CASCADE,
    volume_id INTEGER NOT NULL,
    volume_name TEXT NOT NULL,
    mount_path TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX app_backup_app ON app_backup(app_id, id);
