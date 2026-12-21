package server

import (
	"net/http"
	"surn/internal/auth"
	"surn/internal/problem"
)

func (s *server) updateProfile(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in auth.Registration
	if !s.readJSON(w, r, &in) {
		return
	}
	clean, fields := in.ValidateProfile()
	if len(fields) > 0 {
		writeJSON(w, 422, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	if err := s.store.UpdateProfile(r.Context(), clean.FullName, clean.Username, clean.Email); err != nil {
		internalError(w, r, err)
		return
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "profile.update", "", "")
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, 200, userOf(admin))
}
