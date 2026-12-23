package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

type TeamSettings struct {
	Name            string `json:"name"`
	Description     string `json:"description"`
	Avatar          string `json:"avatar"`
	MCPEnabled      bool   `json:"mcpEnabled"`
	BuildFallback   string `json:"buildFallback"`
	TwoFactorPolicy string `json:"twoFactorPolicy"`
	ScanNewServers  bool   `json:"scanNewServers"`
	ScanBlockPolicy string `json:"scanBlockPolicy"`
	ScanFailPolicy  string `json:"scanFailPolicy"`
	ScanCountMedium string `json:"scanCountMedium"`
	UpdatedAt       int64  `json:"updatedAt"`
}

type TeamMember struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Username     string `json:"username,omitempty"`
	Email        string `json:"email"`
	PasswordHash string `json:"-"`
	Role         string `json:"role"`
	TwoFactor    bool   `json:"twoFactor"`
	IsOwner      bool   `json:"isOwner"`
	CreatedAt    int64  `json:"createdAt"`
}

type TeamInvite struct {
	ID         int64  `json:"id"`
	Email      string `json:"email"`
	Role       string `json:"role"`
	Scopes     string `json:"scopes"`
	Token      string `json:"token"`
	CreatedAt  int64  `json:"createdAt"`
	ExpiresAt  int64  `json:"expiresAt"`
	AcceptedAt int64  `json:"acceptedAt"`
}

func (s *Store) TeamSettings(ctx context.Context) (TeamSettings, error) {
	var out TeamSettings
	var mcp, scan int
	err := s.db.QueryRowContext(ctx, `
		SELECT name, description, avatar_id, mcp_enabled, build_fallback, two_factor_policy,
		       scan_new_servers, scan_block_policy, scan_fail_policy, scan_count_medium, updated_at
		FROM team WHERE id = 1`,
	).Scan(
		&out.Name, &out.Description, &out.Avatar, &mcp, &out.BuildFallback, &out.TwoFactorPolicy,
		&scan, &out.ScanBlockPolicy, &out.ScanFailPolicy, &out.ScanCountMedium, &out.UpdatedAt,
	)
	if err != nil {
		return TeamSettings{}, err
	}
	out.MCPEnabled = mcp != 0
	out.ScanNewServers = scan != 0
	return out, nil
}

func (s *Store) SaveTeamSettings(ctx context.Context, in TeamSettings, now time.Time) (TeamSettings, error) {
	_, err := s.db.ExecContext(ctx, `
		UPDATE team
		SET name = ?, description = ?, mcp_enabled = ?, build_fallback = ?, two_factor_policy = ?,
		    scan_new_servers = ?, scan_block_policy = ?, scan_fail_policy = ?, scan_count_medium = ?, updated_at = ?
		WHERE id = 1`,
		in.Name, in.Description, boolInt(in.MCPEnabled), in.BuildFallback, in.TwoFactorPolicy,
		boolInt(in.ScanNewServers), in.ScanBlockPolicy, in.ScanFailPolicy, in.ScanCountMedium, now.Unix(),
	)
	if err != nil {
		return TeamSettings{}, err
	}
	return s.TeamSettings(ctx)
}

func (s *Store) TeamAvatar(ctx context.Context) ([]byte, error) {
	var data []byte
	err := s.db.QueryRowContext(ctx, "SELECT avatar FROM team WHERE id = 1").Scan(&data)
	if errors.Is(err, sql.ErrNoRows) || len(data) == 0 {
		return nil, ErrNotFound
	}
	return data, err
}

func (s *Store) SetTeamAvatar(ctx context.Context, avatarID string, data []byte) error {
	return s.change(ctx, "UPDATE team SET avatar_id = ?, avatar = ? WHERE id = 1", avatarID, data)
}

func (s *Store) TeamMembers(ctx context.Context) ([]TeamMember, error) {
	list := []TeamMember{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var m TeamMember
		var tf int
		if err := rows.Scan(&m.ID, &m.Name, &m.Email, &m.Role, &tf, &m.CreatedAt); err != nil {
			return err
		}
		m.TwoFactor = tf != 0
		list = append(list, m)
		return nil
	}, "SELECT id, name, email, role, two_factor, created_at FROM team_member ORDER BY id")
	return list, err
}

func (s *Store) UpdateTeamMemberRole(ctx context.Context, id int64, role string) error {
	return s.change(ctx, "UPDATE team_member SET role = ? WHERE id = ?", role, id)
}

func (s *Store) DeleteTeamMember(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM team_member WHERE id = ?", id)
}

func (s *Store) TeamInvites(ctx context.Context) ([]TeamInvite, error) {
	list := []TeamInvite{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var inv TeamInvite
		err := rows.Scan(&inv.ID, &inv.Email, &inv.Role, &inv.Scopes, &inv.Token, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt)
		list = append(list, inv)
		return err
	}, "SELECT id, email, role, scopes, token, created_at, expires_at, accepted_at FROM team_invite ORDER BY id DESC")
	return list, err
}

func (s *Store) CreateTeamInvite(ctx context.Context, email, role, scopes, token string, now time.Time) (TeamInvite, error) {
	ts := now.Unix()
	exp := now.Add(7 * 24 * time.Hour).Unix()
	id, err := insert(ctx, s.db,
		"INSERT INTO team_invite (email, role, scopes, token, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
		email, role, scopes, token, ts, exp)
	if err != nil {
		return TeamInvite{}, err
	}
	return TeamInvite{ID: id, Email: email, Role: role, Scopes: scopes, Token: token, CreatedAt: ts, ExpiresAt: exp}, nil
}

func (s *Store) DeleteTeamInvite(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM team_invite WHERE id = ?", id)
}

func (s *Store) TeamInviteByToken(ctx context.Context, token string, now time.Time) (TeamInvite, error) {
	var inv TeamInvite
	err := s.db.QueryRowContext(ctx,
		"SELECT id, email, role, scopes, token, created_at, expires_at, accepted_at FROM team_invite WHERE token = ?",
		token,
	).Scan(&inv.ID, &inv.Email, &inv.Role, &inv.Scopes, &inv.Token, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt)
	if errors.Is(err, sql.ErrNoRows) || inv.AcceptedAt > 0 || inv.ExpiresAt <= now.Unix() {
		return TeamInvite{}, ErrNotFound
	}
	return inv, err
}

func (s *Store) AcceptTeamInvite(ctx context.Context, token, name, username, passwordHash string, now time.Time) (TeamMember, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return TeamMember{}, err
	}
	defer tx.Rollback()

	var inv TeamInvite
	err = tx.QueryRowContext(ctx,
		"SELECT id, email, role, scopes, token, created_at, expires_at, accepted_at FROM team_invite WHERE token = ?",
		token,
	).Scan(&inv.ID, &inv.Email, &inv.Role, &inv.Scopes, &inv.Token, &inv.CreatedAt, &inv.ExpiresAt, &inv.AcceptedAt)
	if errors.Is(err, sql.ErrNoRows) || inv.AcceptedAt > 0 || inv.ExpiresAt <= now.Unix() {
		return TeamMember{}, ErrNotFound
	}
	if err != nil {
		return TeamMember{}, err
	}

	ts := now.Unix()
	id, err := insert(ctx, tx,
		"INSERT INTO team_member (name, username, email, password_hash, role, two_factor, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)",
		name, username, inv.Email, passwordHash, inv.Role, ts)
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			return TeamMember{}, ErrNameTaken
		}
		return TeamMember{}, err
	}
	if _, err := tx.ExecContext(ctx, "UPDATE team_invite SET accepted_at = ? WHERE id = ?", ts, inv.ID); err != nil {
		return TeamMember{}, err
	}
	if err := tx.Commit(); err != nil {
		return TeamMember{}, err
	}
	return TeamMember{
		ID:        id,
		Name:      name,
		Username:  username,
		Email:     inv.Email,
		Role:      inv.Role,
		TwoFactor: false,
		CreatedAt: ts,
	}, nil
}

func (s *Store) TeamMemberByLogin(ctx context.Context, login string) (TeamMember, error) {
	var m TeamMember
	var tf int
	err := s.db.QueryRowContext(ctx,
		"SELECT id, name, username, email, password_hash, role, two_factor, created_at FROM team_member WHERE (email = ? OR (username <> '' AND username = ?)) AND password_hash <> ''",
		login, login,
	).Scan(&m.ID, &m.Name, &m.Username, &m.Email, &m.PasswordHash, &m.Role, &tf, &m.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return TeamMember{}, ErrNotFound
	}
	m.TwoFactor = tf != 0
	return m, err
}

func (s *Store) TeamMemberByID(ctx context.Context, id int64) (TeamMember, error) {
	var m TeamMember
	var tf int
	err := s.db.QueryRowContext(ctx,
		"SELECT id, name, username, email, password_hash, role, two_factor, created_at FROM team_member WHERE id = ?",
		id,
	).Scan(&m.ID, &m.Name, &m.Username, &m.Email, &m.PasswordHash, &m.Role, &tf, &m.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return TeamMember{}, ErrNotFound
	}
	m.TwoFactor = tf != 0
	return m, err
}
