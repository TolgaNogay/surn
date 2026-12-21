package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// StorageIntegration holds an S3-compatible object storage destination.
type StorageIntegration struct {
	ID             int64  `json:"id"`
	Name           string `json:"name"`
	Provider       string `json:"provider"`
	Endpoint       string `json:"endpoint"`
	Region         string `json:"region"`
	Bucket         string `json:"bucket"`
	Prefix         string `json:"prefix"`
	AccessKey      string `json:"accessKey"`
	SealedSecret   []byte `json:"-"`
	HasSecret      bool   `json:"hasSecret"`
	ForcePathStyle bool   `json:"forcePathStyle"`
	Validated      bool   `json:"validated"`
	ValidatedAt    int64  `json:"validatedAt"`
	CreatedAt      int64  `json:"createdAt"`
}

func scanStorageIntegration(scan func(dest ...any) error) (StorageIntegration, error) {
	var st StorageIntegration
	var fps, val int
	err := scan(
		&st.ID, &st.Name, &st.Provider, &st.Endpoint, &st.Region, &st.Bucket, &st.Prefix,
		&st.AccessKey, &st.SealedSecret, &fps, &val, &st.ValidatedAt, &st.CreatedAt,
	)
	st.ForcePathStyle = fps != 0
	st.Validated = val != 0
	st.HasSecret = len(st.SealedSecret) > 0
	return st, err
}

func (s *Store) StorageIntegrations(ctx context.Context) ([]StorageIntegration, error) {
	list := []StorageIntegration{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		st, err := scanStorageIntegration(rows.Scan)
		if err == nil {
			list = append(list, st)
		}
		return err
	}, `SELECT id, name, provider, endpoint, region, bucket, prefix, access_key, sealed_secret,
		force_path_style, validated, validated_at, created_at
		FROM storage_integration ORDER BY id DESC`)
	return list, err
}

func (s *Store) StorageIntegration(ctx context.Context, id int64) (StorageIntegration, error) {
	row := s.db.QueryRowContext(ctx, `SELECT id, name, provider, endpoint, region, bucket, prefix, access_key, sealed_secret,
		force_path_style, validated, validated_at, created_at
		FROM storage_integration WHERE id = ?`, id)
	st, err := scanStorageIntegration(row.Scan)
	if errors.Is(err, sql.ErrNoRows) {
		return st, ErrNotFound
	}
	return st, err
}

func (s *Store) CreateStorageIntegration(ctx context.Context, st StorageIntegration) (StorageIntegration, error) {
	now := time.Now().Unix()
	fps := 0
	if st.ForcePathStyle {
		fps = 1
	}
	id, err := insert(ctx, s.db, `INSERT INTO storage_integration
		(name, provider, endpoint, region, bucket, prefix, access_key, sealed_secret, force_path_style, validated, validated_at, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
		st.Name, st.Provider, st.Endpoint, st.Region, st.Bucket, st.Prefix, st.AccessKey, st.SealedSecret, fps, now)
	if err != nil {
		return StorageIntegration{}, err
	}
	st.ID = id
	st.CreatedAt = now
	st.HasSecret = len(st.SealedSecret) > 0
	return st, nil
}

func (s *Store) UpdateStorageIntegration(ctx context.Context, st StorageIntegration) error {
	fps := 0
	if st.ForcePathStyle {
		fps = 1
	}
	val := 0
	if st.Validated {
		val = 1
	}
	return s.change(ctx, `UPDATE storage_integration
		SET name = ?, provider = ?, endpoint = ?, region = ?, bucket = ?, prefix = ?, access_key = ?,
		    sealed_secret = ?, force_path_style = ?, validated = ?, validated_at = ?
		WHERE id = ?`,
		st.Name, st.Provider, st.Endpoint, st.Region, st.Bucket, st.Prefix, st.AccessKey,
		st.SealedSecret, fps, val, st.ValidatedAt, st.ID)
}

func (s *Store) SetStorageIntegrationValidated(ctx context.Context, id int64, validated bool, validatedAt int64) error {
	val := 0
	if validated {
		val = 1
	}
	return s.change(ctx, `UPDATE storage_integration SET validated = ?, validated_at = ? WHERE id = ?`,
		val, validatedAt, id)
}

func (s *Store) DeleteStorageIntegration(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM storage_integration WHERE id = ?", id)
}
