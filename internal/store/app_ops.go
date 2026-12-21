package store

import (
	"context"
	"database/sql"
	"time"
)

type AppVolume struct {
	ID        int64  `json:"id"`
	AppID     int64  `json:"appId"`
	Name      string `json:"name"`
	MountPath string `json:"mountPath"`
	CreatedAt int64  `json:"createdAt"`
}

func (s *Store) Volumes(ctx context.Context, appID int64) ([]AppVolume, error) {
	if _, err := s.App(ctx, appID); err != nil {
		return nil, err
	}
	list := []AppVolume{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var v AppVolume
		err := rows.Scan(&v.ID, &v.AppID, &v.Name, &v.MountPath, &v.CreatedAt)
		list = append(list, v)
		return err
	}, "SELECT id, app_id, name, mount_path, created_at FROM app_volume WHERE app_id = ? ORDER BY id", appID)
	return list, err
}

func (s *Store) AddVolume(ctx context.Context, appID int64, name, mountPath string) (AppVolume, error) {
	now := time.Now().Unix()
	id, err := insert(ctx, s.db,
		"INSERT INTO app_volume (app_id, name, mount_path, created_at) VALUES (?, ?, ?, ?)",
		appID, name, mountPath, now)
	if err != nil {
		return AppVolume{}, err
	}
	return AppVolume{ID: id, AppID: appID, Name: name, MountPath: mountPath, CreatedAt: now}, nil
}

func (s *Store) DeleteVolume(ctx context.Context, appID, volumeID int64) error {
	return s.change(ctx, "DELETE FROM app_volume WHERE id = ? AND app_id = ?", volumeID, appID)
}

func (s *Store) UpdateAppHealth(ctx context.Context, appID int64, path string, timeoutSeconds int) error {
	return s.change(ctx, "UPDATE app SET health_path = ?, health_timeout = ? WHERE id = ?", path, timeoutSeconds, appID)
}

func (s *Store) UpdateAppHealthWithMode(ctx context.Context, appID int64, path string, timeoutSeconds int, mode string) error {
	return s.change(ctx, "UPDATE app SET health_path = ?, health_timeout = ?, health_mode = ? WHERE id = ?", path, timeoutSeconds, mode, appID)
}

func (s *Store) UpdateAppLimits(ctx context.Context, appID int64, memoryMB int, cpus float64, pidsLimit int) error {
	return s.change(ctx, "UPDATE app SET memory_mb = ?, cpus = ?, pids_limit = ? WHERE id = ?", memoryMB, cpus, pidsLimit, appID)
}
