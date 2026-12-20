package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"log"
)

type Delivery struct {
	SealedRecipients              []byte `json:"-"`
	Provider, To                  string
	ID, Finished, Created         int64
	Channel, Event, Detail, State string
}

func (s *Store) Notification(ctx context.Context, channel string) ([]byte, error) {
	var data []byte
	err := s.db.QueryRowContext(ctx, "SELECT sealed FROM notification_channel WHERE channel=?", channel).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return data, err
}
func (s *Store) SaveNotification(ctx context.Context, channel string, sealed []byte, events []string) error {
	data, err := json.Marshal(events)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO notification_channel(channel,sealed,events) VALUES(?,?,?)
 ON CONFLICT(channel) DO UPDATE SET sealed=excluded.sealed,events=excluded.events,revision=revision+1`, channel, sealed, string(data))
	return err
}
func (s *Store) Notify(ctx context.Context, event, detail string) {
	_, err := s.db.ExecContext(ctx, `INSERT INTO notification_delivery(channel,revision,event,detail)
 SELECT channel,revision,?,? FROM notification_channel WHERE ? IN (SELECT value FROM json_each(events))`, event, detail, event)
	if err != nil {
		log.Printf("notification queue: %v", err)
	}
}
func (s *Store) TestNotification(ctx context.Context, channel string) (int64, error) {
	var id int64
	err := s.db.QueryRowContext(ctx, `INSERT INTO notification_delivery(channel,revision,event,detail) SELECT channel,revision,'test','' FROM notification_channel WHERE channel=? RETURNING id`, channel).Scan(&id)
	return id, err
}
func (s *Store) Deliveries(ctx context.Context, channel string) ([]Delivery, error) {
	rows := []Delivery{}
	err := s.eachRow(ctx, func(r *sql.Rows) error {
		var d Delivery
		if err := r.Scan(&d.ID, &d.Created, &d.Channel, &d.Event, &d.Detail, &d.State, &d.Finished, &d.Provider, &d.SealedRecipients); err != nil {
			return err
		}
		rows = append(rows, d)
		return nil
	}, "SELECT id,created,channel,event,detail,state,finished,provider,recipients FROM notification_delivery WHERE (?='' OR channel=?) ORDER BY id DESC LIMIT 100", channel, channel)
	return rows, err
}
func (s *Store) Pending(ctx context.Context) (Delivery, []byte, error) {
	var d Delivery
	var data []byte
	err := s.db.QueryRowContext(ctx, `SELECT d.id,d.channel,d.event,d.detail,CASE WHEN d.revision=c.revision THEN c.sealed END FROM notification_delivery d JOIN notification_channel c USING(channel)
 WHERE state='queued' ORDER BY d.id LIMIT 1`).Scan(&d.ID, &d.Channel, &d.Event, &d.Detail, &data)
	return d, data, err
}
func (s *Store) FinishDelivery(ctx context.Context, id int64, state, provider string, recipients []byte) error {
	return s.change(ctx, "UPDATE notification_delivery SET state=?,finished=unixepoch(),provider=?,recipients=? WHERE id=? AND state='queued'", state, provider, recipients, id)
}
func (s *Store) RetryDelivery(ctx context.Context, id int64) error {
	return s.change(ctx, `INSERT INTO notification_delivery(channel,revision,event,detail) SELECT d.channel,c.revision,d.event,d.detail FROM notification_delivery d JOIN notification_channel c USING(channel) WHERE d.id=? AND d.state='failed' AND c.revision=d.revision`, id)
}
