package server

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"surn/internal/auth"
	"surn/internal/notify"
	"surn/internal/problem"
)

func (s *server) notifications(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	name := r.PathValue("channel")
	if !notify.Channel(name) {
		writeError(w, 404, problem.NotFound)
		return
	}
	data, err := s.store.Notification(ctx, name)
	if err != nil {
		internalError(w, r, err)
		return
	}
	saved, err := notify.Decode(s.dataDir, name, data)
	if err != nil {
		internalError(w, r, err)
		return
	}
	switch r.Method {
	case "GET":
		saved.Configured = len(data) > 0
		saved.Secret = ""
		if saved.Events == nil {
			saved.Events = []string{}
		}
		writeJSON(w, 200, saved)
	case "POST":
		if len(data) == 0 {
			writeError(w, 422, "notification_invalid")
			return
		}
		id, err := s.store.TestNotification(ctx, name)
		if err != nil {
			internalError(w, r, err)
			return
		}
		writeJSON(w, 200, map[string]int64{"id": id})
	case "PUT":
		var c notify.Config
		if !s.readJSON(w, r, &c) {
			return
		}
		if name == "telegram" || name == "slack" {
			c.Secret = strings.TrimSpace(c.Secret)
			c.Chat = strings.TrimSpace(c.Chat)
		}
		if c.Secret == "" && c.Provider == saved.Provider && c.Host == saved.Host && c.Port == saved.Port && c.User == saved.User {
			c.Secret = saved.Secret
		}
		if !c.Valid(name) {
			writeError(w, 422, "notification_invalid")
			return
		}
		c.Configured = true
		plain, err := json.Marshal(c)
		if err != nil {
			internalError(w, r, err)
			return
		}
		sealed, err := auth.Seal(s.dataDir, "notification/"+name, plain)
		if err != nil {
			internalError(w, r, err)
			return
		}
		events := c.Events
		if !c.Enabled {
			events = nil
		}
		s.done(w, r, s.store.SaveNotification(ctx, name, sealed, events))
	}
}
func (s *server) history(w http.ResponseWriter, r *http.Request) {
	rows, err := s.store.Deliveries(r.Context(), r.URL.Query().Get("channel"))
	for i, d := range rows {
		if len(d.SealedRecipients) > 0 {
			if to, e := auth.Unseal(s.dataDir, fmt.Sprintf("delivery/%d", d.ID), d.SealedRecipients); e == nil {
				rows[i].To = string(to)
			}
		}
	}
	s.reply(w, r, 200, rows, err)
}
func (s *server) retryNotification(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.RetryDelivery(r.Context(), pathID(r)))
}
