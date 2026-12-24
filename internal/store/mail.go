package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type MailService struct {
	Enabled          bool   `json:"enabled"`
	Hostname         string `json:"hostname"`
	AdminPassSealed  []byte `json:"-"`
	RoundcubeEnabled bool   `json:"roundcubeEnabled"`
	RoundcubeDomain  string `json:"roundcubeDomain"`
	UpdatedAt        int64  `json:"updatedAt"`
}

type MailDomain struct {
	ID                int64  `json:"id"`
	Domain            string `json:"domain"`
	DKIMSelector      string `json:"dkimSelector"`
	DKIMPublicKey     string `json:"dkimPublicKey"`
	DKIMPrivateSealed []byte `json:"-"`
	DNSVerified       bool   `json:"dnsVerified"`
	CreatedAt         int64  `json:"createdAt"`
}

type MailMailbox struct {
	ID        int64  `json:"id"`
	DomainID  int64  `json:"domainId"`
	Domain    string `json:"domain"`
	LocalPart string `json:"localPart"`
	Email     string `json:"email"`
	FullName  string `json:"fullName"`
	QuotaMB   int    `json:"quotaMb"`
	CreatedAt int64  `json:"createdAt"`
}

func (s *Store) MailService(ctx context.Context) (MailService, error) {
	var out MailService
	var enabled, rc int
	err := s.db.QueryRowContext(ctx, `
		SELECT enabled, hostname, admin_pass_sealed, roundcube_enabled, roundcube_domain, updated_at
		FROM mail_service WHERE id = 1`,
	).Scan(&enabled, &out.Hostname, &out.AdminPassSealed, &rc, &out.RoundcubeDomain, &out.UpdatedAt)
	if err != nil {
		return MailService{}, err
	}
	out.Enabled = enabled != 0
	out.RoundcubeEnabled = rc != 0
	return out, nil
}

func (s *Store) SaveMailService(ctx context.Context, in MailService, now time.Time) (MailService, error) {
	_, err := s.db.ExecContext(ctx, `
		UPDATE mail_service
		SET enabled = ?, hostname = ?, admin_pass_sealed = ?, roundcube_enabled = ?, roundcube_domain = ?, updated_at = ?
		WHERE id = 1`,
		boolInt(in.Enabled), in.Hostname, in.AdminPassSealed, boolInt(in.RoundcubeEnabled), in.RoundcubeDomain, now.Unix(),
	)
	if err != nil {
		return MailService{}, err
	}
	return s.MailService(ctx)
}

func (s *Store) MailDomains(ctx context.Context) ([]MailDomain, error) {
	list := []MailDomain{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var d MailDomain
		var verified int
		if err := rows.Scan(&d.ID, &d.Domain, &d.DKIMSelector, &d.DKIMPublicKey, &d.DKIMPrivateSealed, &verified, &d.CreatedAt); err != nil {
			return err
		}
		d.DNSVerified = verified != 0
		list = append(list, d)
		return nil
	}, "SELECT id, domain, dkim_selector, dkim_public_key, dkim_private_sealed, dns_verified, created_at FROM mail_domain ORDER BY id DESC")
	return list, err
}

func (s *Store) MailDomain(ctx context.Context, id int64) (MailDomain, error) {
	var d MailDomain
	var verified int
	err := s.db.QueryRowContext(ctx,
		"SELECT id, domain, dkim_selector, dkim_public_key, dkim_private_sealed, dns_verified, created_at FROM mail_domain WHERE id = ?",
		id,
	).Scan(&d.ID, &d.Domain, &d.DKIMSelector, &d.DKIMPublicKey, &d.DKIMPrivateSealed, &verified, &d.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return MailDomain{}, ErrNotFound
	}
	d.DNSVerified = verified != 0
	return d, err
}

func (s *Store) CreateMailDomain(ctx context.Context, domain, selector, pubKey string, privSealed []byte, now time.Time) (MailDomain, error) {
	ts := now.Unix()
	id, err := insert(ctx, s.db,
		"INSERT INTO mail_domain (domain, dkim_selector, dkim_public_key, dkim_private_sealed, dns_verified, created_at) VALUES (?, ?, ?, ?, 0, ?)",
		domain, selector, pubKey, privSealed, ts)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return MailDomain{}, ErrDomainTaken
		}
		return MailDomain{}, err
	}
	return MailDomain{
		ID:            id,
		Domain:        domain,
		DKIMSelector:  selector,
		DKIMPublicKey: pubKey,
		CreatedAt:     ts,
	}, nil
}

func (s *Store) SetMailDomainVerified(ctx context.Context, id int64, verified bool) error {
	return s.change(ctx, "UPDATE mail_domain SET dns_verified = ? WHERE id = ?", boolInt(verified), id)
}

func (s *Store) DeleteMailDomain(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM mail_domain WHERE id = ?", id)
}

func (s *Store) MailMailboxes(ctx context.Context) ([]MailMailbox, error) {
	list := []MailMailbox{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var m MailMailbox
		if err := rows.Scan(&m.ID, &m.DomainID, &m.Domain, &m.LocalPart, &m.Email, &m.FullName, &m.QuotaMB, &m.CreatedAt); err != nil {
			return err
		}
		list = append(list, m)
		return nil
	}, `SELECT m.id, m.domain_id, d.domain, m.local_part, m.email, m.full_name, m.quota_mb, m.created_at
		FROM mail_mailbox m
		JOIN mail_domain d ON d.id = m.domain_id
		ORDER BY m.id DESC`)
	return list, err
}

func (s *Store) CreateMailMailbox(ctx context.Context, domainID int64, domain, localPart, fullName string, quotaMB int, now time.Time) (MailMailbox, error) {
	ts := now.Unix()
	email := localPart + "@" + domain
	id, err := insert(ctx, s.db,
		"INSERT INTO mail_mailbox (domain_id, local_part, email, full_name, quota_mb, created_at) VALUES (?, ?, ?, ?, ?, ?)",
		domainID, localPart, email, fullName, quotaMB, ts)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return MailMailbox{}, ErrNameTaken
		}
		return MailMailbox{}, err
	}
	return MailMailbox{
		ID:        id,
		DomainID:  domainID,
		Domain:    domain,
		LocalPart: localPart,
		Email:     email,
		FullName:  fullName,
		QuotaMB:   quotaMB,
		CreatedAt: ts,
	}, nil
}

func (s *Store) MailMailbox(ctx context.Context, id int64) (MailMailbox, error) {
	var m MailMailbox
	err := s.db.QueryRowContext(ctx, `
		SELECT m.id, m.domain_id, d.domain, m.local_part, m.email, m.full_name, m.quota_mb, m.created_at
		FROM mail_mailbox m
		JOIN mail_domain d ON d.id = m.domain_id
		WHERE m.id = ?`, id,
	).Scan(&m.ID, &m.DomainID, &m.Domain, &m.LocalPart, &m.Email, &m.FullName, &m.QuotaMB, &m.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return MailMailbox{}, ErrNotFound
	}
	return m, err
}

func (s *Store) UpdateMailMailbox(ctx context.Context, id int64, fullName string, quotaMB int) (MailMailbox, error) {
	res, err := s.db.ExecContext(ctx, `UPDATE mail_mailbox SET full_name = ?, quota_mb = ? WHERE id = ?`, fullName, quotaMB, id)
	if err != nil {
		return MailMailbox{}, err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return MailMailbox{}, err
	}
	if n == 0 {
		return MailMailbox{}, ErrNotFound
	}
	return s.MailMailbox(ctx, id)
}

func (s *Store) DeleteMailMailbox(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM mail_mailbox WHERE id = ?", id)
}

func (s *Store) ClearMailData(ctx context.Context) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "DELETE FROM mail_mailbox"); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM mail_domain"); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE mail_service SET enabled = 0, hostname = '', admin_pass_sealed = NULL, roundcube_enabled = 0, roundcube_domain = '', updated_at = 0 WHERE id = 1"); err != nil {
		return err
	}
	return tx.Commit()
}

// KnownHosts returns unique non-local domains already registered on apps.
func (s *Store) KnownAppDomains(ctx context.Context) ([]string, error) {
	list := []string{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var host string
		if err := rows.Scan(&host); err != nil {
			return err
		}
		list = append(list, host)
		return nil
	}, `SELECT DISTINCT domain FROM app WHERE domain <> '' AND domain NOT LIKE '%.localhost' AND domain NOT LIKE '%.nip.io' AND domain NOT LIKE '%.sslip.io' AND domain NOT LIKE '%.traefik.me' ORDER BY domain`)
	return list, err
}
