package server

import (
	"net/http"
	"strconv"
	"strings"
	"surn/internal/problem"
	"surn/internal/store"
	"time"
	"unicode"
	"unicode/utf8"
)

func (s *server) feedbackList(w http.ResponseWriter, r *http.Request) {
	ownerKey, err := s.feedbackOwnerKey(r)
	if err != nil {
		internalError(w, r, err)
		return
	}
	list, err := s.store.Feedback(r.Context(), ownerKey)
	s.reply(w, r, 200, list, err)
}
func (s *server) createFeedback(w http.ResponseWriter, r *http.Request) {
	var f store.Feedback
	if !s.readJSON(w, r, &f) {
		return
	}
	f.Kind = strings.TrimSpace(f.Kind)
	f.Title = strings.TrimSpace(f.Title)
	f.Message = strings.TrimSpace(f.Message)
	f.Page = strings.TrimSpace(f.Page)
	fields := map[string]problem.Code{}
	if f.Kind != "bug" && f.Kind != "idea" && f.Kind != "question" {
		fields["kind"] = problem.FormInvalid
	}
	if n := utf8.RuneCountInString(f.Title); n < 3 || n > 120 || strings.ContainsFunc(f.Title, unicode.IsControl) {
		fields["title"] = problem.FormInvalid
	}
	if n := utf8.RuneCountInString(f.Message); n < 10 || n > 6000 {
		fields["message"] = problem.FormInvalid
	}
	if utf8.RuneCountInString(f.Page) > 200 || f.Page != "" && (!strings.HasPrefix(f.Page, "/") || strings.HasPrefix(f.Page, "//") || strings.ContainsAny(f.Page, "?#\r\n")) {
		fields["page"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, 422, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	ownerKey, err := s.feedbackOwnerKey(r)
	if err != nil {
		internalError(w, r, err)
		return
	}
	id, err := s.store.CreateFeedback(r.Context(), ownerKey, f)
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, 201, map[string]int64{"id": id})
}

func (s *server) feedbackOwnerKey(r *http.Request) (string, error) {
	if c, err := r.Cookie(sessionCookie); err == nil {
		memberID, valid, err := s.store.SessionMemberID(r.Context(), hashToken(c.Value), time.Now())
		if err != nil {
			return "", err
		}
		if valid && memberID > 0 {
			return "member:" + strconv.FormatInt(memberID, 10), nil
		}
	}
	return "admin", nil
}
