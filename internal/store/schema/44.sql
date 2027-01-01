ALTER TABLE advanced_settings ADD COLUMN monitor_warning_percent INTEGER NOT NULL DEFAULT 80;
ALTER TABLE advanced_settings ADD COLUMN monitor_critical_percent INTEGER NOT NULL DEFAULT 90;
