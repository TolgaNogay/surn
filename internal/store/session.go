package store

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"time"
)

type SessionInfo struct {
	ID         string `json:"id"`
	CreatedAt  int64  `json:"createdAt"`
	LastSeenAt int64  `json:"lastSeenAt"`
	IP         string `json:"ip"`
	UserAgent  string `json:"userAgent"`
	Current    bool   `json:"current"`
}

func newSessionID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *Store) CreateSession(ctx context.Context, tokenHash []byte, expires time.Time) error {
	return s.CreateSessionWithMeta(ctx, tokenHash, expires, "", "")
}

func (s *Store) CreateSessionWithMeta(ctx context.Context, tokenHash []byte, expires time.Time, ip, userAgent string) error {
	return s.CreateMemberSessionWithMeta(ctx, 0, tokenHash, expires, ip, userAgent)
}

func (s *Store) CreateMemberSessionWithMeta(ctx context.Context, memberID int64, tokenHash []byte, expires time.Time, ip, userAgent string) error {
	now := time.Now().Unix()
	if len(userAgent) > 200 {
		userAgent = userAgent[:200]
	}
	_, err := s.db.ExecContext(ctx,
		"INSERT INTO session (token_hash, expires_at, session_id, created_at, last_seen_at, ip, user_agent, member_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		tokenHash, expires.Unix(), newSessionID(), now, now, ip, userAgent, memberID)
	return err
}

func (s *Store) SessionValid(ctx context.Context, tokenHash []byte, now time.Time) (bool, error) {
	_, valid, err := s.SessionMemberID(ctx, tokenHash, now)
	return valid, err
}

func (s *Store) SessionMemberID(ctx context.Context, tokenHash []byte, now time.Time) (int64, bool, error) {
	var memberID int64
	err := s.db.QueryRowContext(ctx,
		"SELECT member_id FROM session WHERE token_hash = ? AND expires_at > ?",
		tokenHash, now.Unix()).Scan(&memberID)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, false, nil
	}
	if err != nil {
		return 0, false, err
	}
	_, _ = s.db.ExecContext(ctx,
		"UPDATE session SET last_seen_at = ? WHERE token_hash = ? AND last_seen_at < ?",
		now.Unix(), tokenHash, now.Unix()-60)
	return memberID, true, nil
}

func (s *Store) Sessions(ctx context.Context, currentHash []byte, now time.Time) ([]SessionInfo, error) {
	list := []SessionInfo{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var h []byte
		var info SessionInfo
		if err := rows.Scan(&h, &info.ID, &info.CreatedAt, &info.LastSeenAt, &info.IP, &info.UserAgent); err != nil {
			return err
		}
		info.Current = bytes.Equal(h, currentHash)
		list = append(list, info)
		return nil
	}, "SELECT token_hash, session_id, created_at, last_seen_at, ip, user_agent FROM session WHERE expires_at > ? ORDER BY last_seen_at DESC, created_at DESC", now.Unix())
	return list, err
}

func (s *Store) DeleteSession(ctx context.Context, tokenHash []byte) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE token_hash = ?", tokenHash)
	return err
}

func (s *Store) DeleteSessionByID(ctx context.Context, id string) error {
	return s.change(ctx, "DELETE FROM session WHERE session_id = ?", id)
}

func (s *Store) DeleteOtherSessions(ctx context.Context, keepHash []byte) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE token_hash <> ?", keepHash)
	return err
}

func (s *Store) DeleteExpiredSessions(ctx context.Context, now time.Time) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM session WHERE expires_at <= ?", now.Unix())
	return err
}
