package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"
)

// TagResource links a tag to a project, app, or remote server.
type TagResource struct {
	ResourceType string `json:"resourceType"`
	ResourceID   int64  `json:"resourceId"`
}

// Tag represents a label that can be attached to resources.
type Tag struct {
	ID        int64         `json:"id"`
	Name      string        `json:"name"`
	Color     string        `json:"color"`
	CreatedAt int64         `json:"createdAt"`
	Resources []TagResource `json:"resources"`
}

func (s *Store) Tags(ctx context.Context) ([]Tag, error) {
	list := []Tag{}
	byID := map[int64]int{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var t Tag
		if err := rows.Scan(&t.ID, &t.Name, &t.Color, &t.CreatedAt); err != nil {
			return err
		}
		t.Resources = []TagResource{}
		byID[t.ID] = len(list)
		list = append(list, t)
		return nil
	}, "SELECT id, name, color, created_at FROM tag ORDER BY name COLLATE NOCASE")
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return list, nil
	}
	err = s.eachRow(ctx, func(rows *sql.Rows) error {
		var tagID int64
		var res TagResource
		if err := rows.Scan(&tagID, &res.ResourceType, &res.ResourceID); err != nil {
			return err
		}
		if idx, ok := byID[tagID]; ok {
			list[idx].Resources = append(list[idx].Resources, res)
		}
		return nil
	}, "SELECT tag_id, resource_type, resource_id FROM resource_tag ORDER BY resource_type, resource_id")
	return list, err
}

func (s *Store) CreateTag(ctx context.Context, name, color string) (Tag, error) {
	now := time.Now().Unix()
	id, err := insert(ctx, s.db, "INSERT INTO tag (name, color, created_at) VALUES (?, ?, ?)", name, color, now)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			return Tag{}, ErrNameTaken
		}
		return Tag{}, err
	}
	return Tag{ID: id, Name: name, Color: color, CreatedAt: now, Resources: []TagResource{}}, nil
}

func (s *Store) UpdateTag(ctx context.Context, id int64, name, color string) error {
	err := s.change(ctx, "UPDATE tag SET name = ?, color = ? WHERE id = ?", name, color, id)
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "unique") {
		return ErrNameTaken
	}
	return err
}

func (s *Store) SetTagResources(ctx context.Context, tagID int64, resources []TagResource) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM tag WHERE id = ?", tagID).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM resource_tag WHERE tag_id = ?", tagID); err != nil {
			return err
		}
		for _, r := range resources {
			if _, err := tx.ExecContext(ctx,
				"INSERT OR IGNORE INTO resource_tag (tag_id, resource_type, resource_id) VALUES (?, ?, ?)",
				tagID, r.ResourceType, r.ResourceID); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *Store) DeleteTag(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM tag WHERE id = ?", id)
}

// SetAppTags only changes this app's assignments, preserving all other resources.
func (s *Store) SetAppTags(ctx context.Context, appID int64, tagIDs []int64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var exists int
		if err := tx.QueryRowContext(ctx, "SELECT 1 FROM app WHERE id=?", appID).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM resource_tag WHERE resource_type='app' AND resource_id=?", appID); err != nil {
			return err
		}
		for _, id := range tagIDs {
			result, err := tx.ExecContext(ctx, "INSERT OR IGNORE INTO resource_tag(tag_id,resource_type,resource_id) SELECT id,'app',? FROM tag WHERE id=?", appID, id)
			if err := requireRow(result, err, ErrNotFound); err != nil {
				return err
			}
		}
		return nil
	})
}
