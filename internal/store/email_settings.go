package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// EmailSettings holds instance transactional email delivery settings.
type EmailSettings struct {
	DeliveryMode     string
	FromName         string
	FromAddress      string
	NotifFromName    string
	NotifFromAddress string
	SealedResendKey  []byte
	ActiveSMTPID     int64
	UpdatedAt        int64
}

// SMTPServer holds one named SMTP configuration profile.
type SMTPServer struct {
	ID             int64
	Name           string
	Host           string
	Port           int
	Encryption     string
	Username       string
	SealedPassword []byte
	TimeoutSec     int
	EHLODomain     string
	UpdatedAt      int64
}

// EmailSettings returns saved email delivery settings or sensible defaults.
func (s *Store) EmailSettings(ctx context.Context) (EmailSettings, error) {
	var out EmailSettings
	err := s.db.QueryRowContext(ctx, `
		SELECT delivery_mode, from_name, from_address, notif_from_name, notif_from_address,
		       sealed_resend_key, active_smtp_id, updated_at
		FROM email_settings WHERE id = 1`,
	).Scan(
		&out.DeliveryMode, &out.FromName, &out.FromAddress, &out.NotifFromName, &out.NotifFromAddress,
		&out.SealedResendKey, &out.ActiveSMTPID, &out.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return EmailSettings{DeliveryMode: "none", FromName: "Surn", ActiveSMTPID: 1}, nil
	}
	return out, err
}

// SaveEmailSettings persists transactional email delivery settings.
func (s *Store) SaveEmailSettings(ctx context.Context, in EmailSettings, now time.Time) (EmailSettings, error) {
	ts := now.Unix()
	sealedResend := in.SealedResendKey
	if sealedResend == nil {
		sealedResend = []byte{}
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO email_settings (
			id, delivery_mode, from_name, from_address, notif_from_name, notif_from_address,
			sealed_resend_key, active_smtp_id, updated_at
		) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			delivery_mode = excluded.delivery_mode,
			from_name = excluded.from_name,
			from_address = excluded.from_address,
			notif_from_name = excluded.notif_from_name,
			notif_from_address = excluded.notif_from_address,
			sealed_resend_key = excluded.sealed_resend_key,
			active_smtp_id = excluded.active_smtp_id,
			updated_at = excluded.updated_at`,
		in.DeliveryMode, in.FromName, in.FromAddress, in.NotifFromName, in.NotifFromAddress,
		sealedResend, in.ActiveSMTPID, ts,
	)
	if err != nil {
		return EmailSettings{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}

// SMTPServers returns all configured SMTP server profiles sorted by ID.
func (s *Store) SMTPServers(ctx context.Context) ([]SMTPServer, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, name, host, port, encryption, username, sealed_password, timeout_sec, ehlo_domain, updated_at
		FROM smtp_server ORDER BY id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []SMTPServer
	for rows.Next() {
		var item SMTPServer
		if err := rows.Scan(
			&item.ID, &item.Name, &item.Host, &item.Port, &item.Encryption, &item.Username,
			&item.SealedPassword, &item.TimeoutSec, &item.EHLODomain, &item.UpdatedAt,
		); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}

// SMTPServer returns one SMTP server by ID or ErrNotFound.
func (s *Store) SMTPServer(ctx context.Context, id int64) (SMTPServer, error) {
	var item SMTPServer
	err := s.db.QueryRowContext(ctx, `
		SELECT id, name, host, port, encryption, username, sealed_password, timeout_sec, ehlo_domain, updated_at
		FROM smtp_server WHERE id = ?`, id,
	).Scan(
		&item.ID, &item.Name, &item.Host, &item.Port, &item.Encryption, &item.Username,
		&item.SealedPassword, &item.TimeoutSec, &item.EHLODomain, &item.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return SMTPServer{}, ErrNotFound
	}
	return item, err
}

// CreateSMTPServer creates a new named SMTP profile.
func (s *Store) CreateSMTPServer(ctx context.Context, name string, now time.Time) (SMTPServer, error) {
	ts := now.Unix()
	res, err := s.db.ExecContext(ctx, `
		INSERT INTO smtp_server (name, port, encryption, timeout_sec, updated_at)
		VALUES (?, 587, 'starttls', 30, ?)`, name, ts,
	)
	if err != nil {
		return SMTPServer{}, writeError(err, ErrNotFound)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return SMTPServer{}, err
	}
	return s.SMTPServer(ctx, id)
}

// RenameSMTPServer updates the display name of an SMTP server.
func (s *Store) RenameSMTPServer(ctx context.Context, id int64, name string, now time.Time) error {
	return s.change(ctx, `UPDATE smtp_server SET name = ?, updated_at = ? WHERE id = ?`, name, now.Unix(), id)
}

// SaveSMTPServer updates the connection, authentication, and timeout fields of an SMTP server.
func (s *Store) SaveSMTPServer(ctx context.Context, in SMTPServer, now time.Time) (SMTPServer, error) {
	ts := now.Unix()
	res, err := s.db.ExecContext(ctx, `
		UPDATE smtp_server
		SET host = ?, port = ?, encryption = ?, username = ?, sealed_password = ?,
		    timeout_sec = ?, ehlo_domain = ?, updated_at = ?
		WHERE id = ?`,
		in.Host, in.Port, in.Encryption, in.Username, in.SealedPassword,
		in.TimeoutSec, in.EHLODomain, ts, in.ID,
	)
	if err := requireRow(res, err, ErrNotFound); err != nil {
		return SMTPServer{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}
