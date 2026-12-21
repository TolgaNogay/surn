package server

import (
	"net/http"
	"surn/internal/auth"
	"surn/internal/problem"
)

func (s *server) changePassword(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct{ Password, NewPassword, PasswordConfirm string }
	if !s.readJSON(w, r, &in) {
		return
	}
	if !s.confirmPassword(w, r, in.Password) {
		return
	}
	fields := auth.CheckPassword(in.NewPassword, in.PasswordConfirm)
	if code, ok := fields["password"]; ok {
		delete(fields, "password")
		fields["newPassword"] = code
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	hash, err := auth.HashPassword(in.NewPassword)
	if err != nil {
		internalError(w, r, err)
		return
	}
	if err = s.store.SetPassword(r.Context(), hash); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "password.change", "", "")
	setCookie(w, s.isHTTPS(r), "", -1)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}
