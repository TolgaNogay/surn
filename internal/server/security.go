package server

import (
	"net/http"
	"time"
)

func (s *server) audit(r *http.Request, action, target, detail string) {
	s.store.RecordAudit(r.Context(), action, target, s.clientKey(r), detail)
}

func (s *server) sessionsList(w http.ResponseWriter, r *http.Request) {
	tokenHash, ok := s.session(w, r)
	if !ok {
		return
	}
	list, err := s.store.Sessions(r.Context(), tokenHash, time.Now())
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) revokeSession(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	sid := r.PathValue("sid")
	err := s.store.DeleteSessionByID(r.Context(), sid)
	if err == nil {
		s.audit(r, "session.revoke", sid, "")
	}
	s.done(w, r, err)
}

func (s *server) revokeOtherSessions(w http.ResponseWriter, r *http.Request) {
	tokenHash, ok := s.session(w, r)
	if !ok {
		return
	}
	var in struct{ Password string }
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	err := s.store.DeleteOtherSessions(r.Context(), tokenHash)
	if err == nil {
		s.audit(r, "session.revoke_others", "", "")
	}
	s.done(w, r, err)
}

func (s *server) auditLogs(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	list, err := s.store.AuditLogs(r.Context(), 100)
	s.reply(w, r, http.StatusOK, list, err)
}
