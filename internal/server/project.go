package server

import (
	"errors"
	"net/http"
	"strconv"

	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) projectRoutes(mux *http.ServeMux) {
	for pattern, handler := range map[string]http.HandlerFunc{
		"GET /api/projects":                    s.projects,
		"POST /api/projects":                   s.createProject,
		"PUT /api/projects/{id}":               s.updateProject,
		"DELETE /api/projects/{id}":            s.deleteProject,
		"POST /api/projects/{id}/environments": s.createEnvironment,
		"PUT /api/environments/{id}":           s.renameEnvironment,
		"DELETE /api/environments/{id}":        s.deleteEnvironment,
		"GET /api/environments/{id}/apps":      s.apps,
		"POST /api/environments/{id}/apps":     s.createApp,
		"PUT /api/apps/{id}":                   s.updateApp,
		"DELETE /api/apps/{id}":                s.deleteApp,
	} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if _, ok := s.session(w, r); ok {
				handler(w, r)
			}
		})
	}
}

func (s *server) projects(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Projects(r.Context())
	s.reply(w, r, http.StatusOK, list, err)
}

type projectForm struct{ Name, Description string }

// readProject answers the request and returns false when the form has a mistake.
func (s *server) readProject(w http.ResponseWriter, r *http.Request) (in projectForm, ok bool) {
	if !s.readJSON(w, r, &in) {
		return in, false
	}
	var message string
	if in.Name, message = project.CleanName(in.Name); message != "" {
		fieldError(w, "name", message)
		return in, false
	}
	if in.Description == "" {
		return in, true
	}
	if in.Description, message = project.CleanName(in.Description); message != "" {
		fieldError(w, "description", message)
		return in, false
	}
	return in, true
}

func (s *server) createProject(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readProject(w, r); ok {
		p, err := s.store.CreateProject(r.Context(), in.Name, in.Description)
		s.reply(w, r, http.StatusCreated, p, err)
	}
}

func (s *server) updateProject(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readProject(w, r); ok {
		s.done(w, r, s.store.UpdateProject(r.Context(), pathID(r), in.Name, in.Description))
	}
}

func (s *server) deleteProject(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.DeleteProject(r.Context(), pathID(r)))
}

func (s *server) readEnvironment(w http.ResponseWriter, r *http.Request) (name string, ok bool) {
	var in struct{ Name string }
	if !s.readJSON(w, r, &in) {
		return "", false
	}
	name, message := project.CleanSlug(in.Name)
	if message != "" {
		fieldError(w, "name", message)
		return "", false
	}
	return name, true
}

func (s *server) createEnvironment(w http.ResponseWriter, r *http.Request) {
	if name, ok := s.readEnvironment(w, r); ok {
		e, err := s.store.CreateEnvironment(r.Context(), pathID(r), name)
		s.reply(w, r, http.StatusCreated, e, err)
	}
}

func (s *server) renameEnvironment(w http.ResponseWriter, r *http.Request) {
	if name, ok := s.readEnvironment(w, r); ok {
		s.done(w, r, s.store.RenameEnvironment(r.Context(), pathID(r), name))
	}
}

func (s *server) deleteEnvironment(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.DeleteEnvironment(r.Context(), pathID(r)))
}

func (s *server) apps(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Apps(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) readApp(w http.ResponseWriter, r *http.Request) (a project.App, ok bool) {
	if !s.readJSON(w, r, &a) {
		return a, false
	}
	a, fields := a.Clean()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: "Formdaki hataları düzelt.", Fields: fields})
		return a, false
	}
	return a, true
}

func (s *server) createApp(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readApp(w, r); ok {
		a, err := s.store.CreateApp(r.Context(), pathID(r), in)
		s.reply(w, r, http.StatusCreated, a, err)
	}
}

func (s *server) updateApp(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readApp(w, r); ok {
		s.done(w, r, s.store.UpdateApp(r.Context(), pathID(r), in))
	}
}

func (s *server) deleteApp(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.DeleteApp(r.Context(), pathID(r)))
}

// pathID returns 0 for anything that is not a number, which no row has.
func pathID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id
}

func (s *server) done(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// reply sends v, or says what went wrong in the store.
func (s *server) reply(w http.ResponseWriter, r *http.Request, status int, v any, err error) {
	switch {
	case err == nil:
		writeJSON(w, status, v)
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, "Bulunamadı. Silinmiş olabilir.")
	case errors.Is(err, store.ErrNameTaken):
		fieldError(w, "name", "Bu ad zaten kullanılıyor.")
	case errors.Is(err, store.ErrDomainTaken):
		fieldError(w, "domain", "Bu domain başka bir uygulamada kullanılıyor.")
	case errors.Is(err, store.ErrNotEmpty):
		writeError(w, http.StatusConflict, "Önce içindeki kaynakları sil.")
	case errors.Is(err, store.ErrLastEnvironment):
		writeError(w, http.StatusConflict, "Projenin en az bir ortamı olmalı.")
	default:
		internalError(w, r, err)
	}
}
