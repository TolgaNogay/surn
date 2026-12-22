package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type AppBackup struct {
	ID         int64  `json:"id"`
	AppID      int64  `json:"appId"`
	VolumeID   int64  `json:"volumeId"`
	VolumeName string `json:"volumeName"`
	MountPath  string `json:"mountPath"`
	Size       int64  `json:"size"`
	CreatedAt  int64  `json:"createdAt"`
}

func scanAppBackup(row interface{ Scan(...any) error }) (b AppBackup, err error) {
	err = row.Scan(&b.ID, &b.AppID, &b.VolumeID, &b.VolumeName, &b.MountPath, &b.Size, &b.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return
}

func (s *Store) AppBackups(ctx context.Context, appID int64) ([]AppBackup, error) {
	if _, err := s.App(ctx, appID); err != nil {
		return nil, err
	}
	list := []AppBackup{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		b, err := scanAppBackup(rows)
		if err == nil {
			list = append(list, b)
		}
		return err
	}, "SELECT id, app_id, volume_id, volume_name, mount_path, size, created_at FROM app_backup WHERE app_id = ? ORDER BY id DESC", appID)
	return list, err
}

func (s *Store) AppBackup(ctx context.Context, appID, id int64) (AppBackup, error) {
	return scanAppBackup(s.db.QueryRowContext(ctx, "SELECT id, app_id, volume_id, volume_name, mount_path, size, created_at FROM app_backup WHERE app_id = ? AND id = ?", appID, id))
}

func (s *Store) AddAppBackup(ctx context.Context, v AppVolume, size int64) (AppBackup, error) {
	b := AppBackup{AppID: v.AppID, VolumeID: v.ID, VolumeName: v.Name, MountPath: v.MountPath, Size: size, CreatedAt: time.Now().Unix()}
	id, err := insert(ctx, s.db, "INSERT INTO app_backup (app_id, volume_id, volume_name, mount_path, size, created_at) VALUES (?, ?, ?, ?, ?, ?)", b.AppID, b.VolumeID, b.VolumeName, b.MountPath, b.Size, b.CreatedAt)
	b.ID = id
	return b, err
}

func (s *Store) DeleteAppBackup(ctx context.Context, appID, id int64) error {
	return s.change(ctx, "DELETE FROM app_backup WHERE app_id = ? AND id = ?", appID, id)
}
