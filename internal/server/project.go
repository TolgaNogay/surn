package server

import (
	"errors"
	"log"
	"net/http"
	"strconv"

	"surn/internal/deployer"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) projectRoutes(mux *http.ServeMux) {
	for pattern, handler := range map[string]http.HandlerFunc{
		"GET /api/projects":                      s.projects,
		"POST /api/projects":                     s.createProject,
		"PUT /api/projects/{id}":                 s.updateProject,
		"DELETE /api/projects/{id}":              s.deleteProject,
		"POST /api/projects/{id}/environments":   s.createEnvironment,
		"PUT /api/environments/{id}":             s.renameEnvironment,
		"DELETE /api/environments/{id}":          s.deleteEnvironment,
		"GET /api/environments/{id}/apps":        s.apps,
		"POST /api/environments/{id}/apps":       s.createApp,
		"PUT /api/apps/{id}":                     s.updateApp,
		"DELETE /api/apps/{id}":                  s.deleteApp,
		"GET /api/apps/{id}":                     s.app,
		"GET /api/apps/{id}/logs":                s.appLog,
		"POST /api/apps/{id}/stop":               s.stopApp,
		"POST /api/apps/{id}/start":              s.startApp,
		"GET /api/apps/{id}/deployments":         s.deployments,
		"POST /api/apps/{id}/deployments":        s.deploy,
		"GET /api/apps/{id}/variables":           s.variables,
		"PUT /api/apps/{id}/variables":           s.setVariables,
		"GET /api/apps/{id}/variables/{name}":    s.variable,
		"DELETE /api/apps/{id}/variables/{name}": s.deleteVariable,
		"GET /api/deployments":                   s.recentDeployments,
		"GET /api/server":                        s.machine,
		"GET /api/deployments/{id}":              s.deployment,
		"POST /api/deployments/{id}/cancel":      s.cancelDeployment,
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
	var wrong problem.Code
	if in.Name, wrong = project.CleanName(in.Name); wrong != "" {
		fieldError(w, "name", wrong)
		return in, false
	}
	if in.Description, wrong = project.CleanDescription(in.Description); wrong != "" {
		fieldError(w, "description", wrong)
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
	name, wrong := project.CleanSlug(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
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

func (s *server) readApp(w http.ResponseWriter, r *http.Request) (a project.App, ok bool) {
	if !s.readJSON(w, r, &a) {
		return a, false
	}
	a, fields := a.Clean()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return a, false
	}
	return a, true
}

func (s *server) createApp(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readApp(w, r); ok {
		a, err := s.store.CreateApp(r.Context(), pathID(r), in)
		s.reply(w, r, http.StatusCreated, s.viewApps(r.Context(), []store.App{a})[0], err)
	}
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
		writeError(w, http.StatusNotFound, problem.NotFound)
	case errors.Is(err, store.ErrNameTaken):
		fieldError(w, "name", problem.NameTaken)
	case errors.Is(err, store.ErrDomainTaken):
		fieldError(w, "domain", problem.DomainTaken)
	case errors.Is(err, store.ErrNotEmpty):
		writeError(w, http.StatusConflict, problem.NotEmpty)
	case errors.Is(err, store.ErrLastEnvironment):
		writeError(w, http.StatusConflict, problem.LastEnvironment)
	default:
		code, known := deployer.ProblemOf(err)
		switch {
		case !known:
			internalError(w, r, err)
		case code == problem.NotDeployed || code == problem.DeploymentNotActive:
			writeError(w, http.StatusConflict, code)
		default:
			log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
			writeError(w, http.StatusServiceUnavailable, code)
		}
	}
}
