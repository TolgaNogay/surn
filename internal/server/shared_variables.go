package server

import (
	"net/http"
	"strconv"

	"surn/internal/problem"
	"surn/internal/store"
)

func (s *server) sharedVariablesList(w http.ResponseWriter, r *http.Request, scope string, projectID int64) {
	list, err := s.store.SharedVariables(r.Context(), scope, projectID)
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) sharedVariableGet(w http.ResponseWriter, r *http.Request, scope string, projectID int64) {
	list, err := s.deploys.SharedVariables(r.Context(), scope, projectID)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	name := r.PathValue("name")
	for _, v := range list {
		if v.Name == name {
			s.reply(w, r, http.StatusOK, map[string]any{
				"name":      v.Name,
				"value":     v.Value,
				"buildtime": v.Buildtime,
				"runtime":   v.Runtime,
				"literal":   v.Literal,
			}, nil)
			return
		}
	}
	s.reply(w, r, 0, nil, store.ErrNotFound)
}

func (s *server) sharedVariablesPut(w http.ResponseWriter, r *http.Request, scope string, projectID int64) {
	var in struct{ Variables []variableInput }
	if !s.readJSON(w, r, &in) {
		return
	}
	parsed, fields := parseVariables(in.Variables)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	err := s.deploys.SetSharedVariables(r.Context(), scope, projectID, parsed)
	if err == nil {
		s.audit(r, "variable."+scope+".save", strconv.FormatInt(projectID, 10), strconv.Itoa(len(parsed)))
	}
	s.done(w, r, err)
}

func (s *server) sharedVariableDelete(w http.ResponseWriter, r *http.Request, scope string, projectID int64) {
	name := r.PathValue("name")
	err := s.store.DeleteSharedVariable(r.Context(), scope, projectID, name)
	if err == nil {
		s.audit(r, "variable."+scope+".delete", strconv.FormatInt(projectID, 10), name)
	}
	s.done(w, r, err)
}

func (s *server) globalVariables(w http.ResponseWriter, r *http.Request) {
	s.sharedVariablesList(w, r, "global", 0)
}
func (s *server) globalVariable(w http.ResponseWriter, r *http.Request) {
	s.sharedVariableGet(w, r, "global", 0)
}
func (s *server) setGlobalVariables(w http.ResponseWriter, r *http.Request) {
	s.sharedVariablesPut(w, r, "global", 0)
}
func (s *server) deleteGlobalVariable(w http.ResponseWriter, r *http.Request) {
	s.sharedVariableDelete(w, r, "global", 0)
}

func (s *server) projectVariables(w http.ResponseWriter, r *http.Request) {
	s.sharedVariablesList(w, r, "project", pathID(r))
}
func (s *server) projectVariable(w http.ResponseWriter, r *http.Request) {
	s.sharedVariableGet(w, r, "project", pathID(r))
}
func (s *server) setProjectVariables(w http.ResponseWriter, r *http.Request) {
	s.sharedVariablesPut(w, r, "project", pathID(r))
}
func (s *server) deleteProjectVariable(w http.ResponseWriter, r *http.Request) {
	s.sharedVariableDelete(w, r, "project", pathID(r))
}
