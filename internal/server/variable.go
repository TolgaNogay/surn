package server

import (
	"net/http"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

// variables lists only the names. A value leaves the server when someone asks to see it.
func (s *server) variables(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.App(r.Context(), pathID(r)); err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	list, err := s.store.Variables(r.Context(), pathID(r))
	names := make([]string, len(list))
	for i, v := range list {
		names[i] = v.Name
	}
	s.reply(w, r, http.StatusOK, names, err)
}

func (s *server) variable(w http.ResponseWriter, r *http.Request) {
	values, err := s.deploys.Variables(r.Context(), pathID(r))
	value, ok := values[r.PathValue("name")]
	if err == nil && !ok {
		err = store.ErrNotFound
	}
	s.reply(w, r, http.StatusOK, map[string]string{"value": value}, err)
}

func (s *server) setVariables(w http.ResponseWriter, r *http.Request) {
	var in struct{ Variables []project.Variable }
	if !s.readJSON(w, r, &in) {
		return
	}
	for i, v := range in.Variables {
		clean, fields := v.Clean()
		if len(fields) > 0 {
			writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
			return
		}
		in.Variables[i] = clean
	}
	s.done(w, r, s.deploys.SetVariables(r.Context(), pathID(r), in.Variables))
}

func (s *server) deleteVariable(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.DeleteVariable(r.Context(), pathID(r), r.PathValue("name")))
}
