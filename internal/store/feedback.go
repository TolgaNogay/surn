package store

import (
	"context"
	"database/sql"
)

type Feedback struct {
	State   string `json:"state"`
	Sent    int64  `json:"sent"`
	ID      int64  `json:"id"`
	Kind    string `json:"kind"`
	Title   string `json:"title"`
	Message string `json:"message"`
	Page    string `json:"page"`
	Created int64  `json:"created"`
}

func (s *Store) Feedback(ctx context.Context, ownerKey string) ([]Feedback, error) {
	list := []Feedback{}
	err := s.eachRow(ctx, func(r *sql.Rows) error {
		var v Feedback
		if err := r.Scan(&v.ID, &v.Kind, &v.Title, &v.Message, &v.Page, &v.Created, &v.State, &v.Sent); err != nil {
			return err
		}
		list = append(list, v)
		return nil
	}, "SELECT id,kind,title,message,page,created,state,sent FROM feedback WHERE owner_key = ? ORDER BY id DESC LIMIT 100", ownerKey)
	return list, err
}
func (s *Store) CreateFeedback(ctx context.Context, ownerKey string, f Feedback) (int64, error) {
	result, err := s.db.ExecContext(ctx, "INSERT INTO feedback(owner_key,kind,title,message,page) VALUES(?,?,?,?,?)", ownerKey, f.Kind, f.Title, f.Message, f.Page)
	if err != nil {
		return 0, err
	}
	return result.LastInsertId()
}

func (s *Store) FeedbackResult(ctx context.Context, id int64, state string) error {
	return s.change(ctx, "UPDATE feedback SET state=?,sent=CASE WHEN ?='sent' THEN unixepoch() ELSE 0 END WHERE id=?", state, state, id)
}
