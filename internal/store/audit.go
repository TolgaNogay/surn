package store

import (
	"context"
	"database/sql"
	"time"
)

type AuditEntry struct {
	ID        int64  `json:"id"`
	CreatedAt int64  `json:"createdAt"`
	Action    string `json:"action"`
	Target    string `json:"target"`
	IP        string `json:"ip"`
	Detail    string `json:"detail"`
}

const maxAuditEntries = 500

func (s *Store) RecordAudit(ctx context.Context, action, target, ip, detail string) {
	if s == nil {
		return
	}
	if len(detail) > 200 {
		detail = detail[:200]
	}
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO audit_log (created_at, action, target, ip, detail) VALUES (?, ?, ?, ?, ?)",
		time.Now().Unix(), action, target, ip, detail)
	if err == nil {
		_, _ = s.db.ExecContext(ctx,
			"DELETE FROM audit_log WHERE id NOT IN (SELECT id FROM audit_log ORDER BY id DESC LIMIT ?)",
			maxAuditEntries)
	}
}

func (s *Store) AuditLogs(ctx context.Context, limit int) ([]AuditEntry, error) {
	if limit <= 0 || limit > maxAuditEntries {
		limit = 100
	}
	list := []AuditEntry{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var e AuditEntry
		err := rows.Scan(&e.ID, &e.CreatedAt, &e.Action, &e.Target, &e.IP, &e.Detail)
		list = append(list, e)
		return err
	}, "SELECT id, created_at, action, target, ip, detail FROM audit_log ORDER BY id DESC LIMIT ?", limit)
	return list, err
}
