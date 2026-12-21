package store

import (
	"context"
	"database/sql"
	"errors"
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
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	TwoFactor bool   `json:"twoFactor"`
	IsOwner   bool   `json:"isOwner"`
	CreatedAt int64  `json:"createdAt"`
}

type TeamInvite struct {
	ID        int64  `json:"id"`
	Email     string `json:"email"`
	Role      string `json:"role"`
	Scopes    string `json:"scopes"`
	Token     string `json:"token"`
	CreatedAt int64  `json:"createdAt"`
	ExpiresAt int64  `json:"expiresAt"`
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
		err := rows.Scan(&inv.ID, &inv.Email, &inv.Role, &inv.Scopes, &inv.Token, &inv.CreatedAt, &inv.ExpiresAt)
		list = append(list, inv)
		return err
	}, "SELECT id, email, role, scopes, token, created_at, expires_at FROM team_invite ORDER BY id DESC")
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
