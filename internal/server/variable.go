package server

import (
	"net/http"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type variableInput struct {
	Name      string `json:"name"`
	Value     string `json:"value"`
	Buildtime *bool  `json:"buildtime"`
	Runtime   *bool  `json:"runtime"`
	Literal   *bool  `json:"literal"`
}

func parseVariables(inputs []variableInput) ([]project.AppVariable, map[string]problem.Code) {
	out := make([]project.AppVariable, 0, len(inputs))
	seen := map[string]int{}
	for _, in := range inputs {
		clean, fields := (project.Variable{Name: in.Name, Value: in.Value}).Clean()
		if len(fields) > 0 {
			return nil, fields
		}
		runtime := true
		if in.Runtime != nil {
			runtime = *in.Runtime
		}
		item := project.AppVariable{
			Variable:  clean,
			Buildtime: in.Buildtime != nil && *in.Buildtime,
			Runtime:   runtime,
			Literal:   in.Literal != nil && *in.Literal,
		}
		if idx, ok := seen[clean.Name]; ok {
			out[idx] = item
		} else {
			seen[clean.Name] = len(out)
			out = append(out, item)
		}
	}
	return out, nil
}

// variables lists only the names. A value leaves the server when someone asks to see it.
func (s *server) variables(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.AppVariables(r.Context(), pathID(r))
	names := make([]string, len(list))
	for i, v := range list {
		names[i] = v.Name
	}
	s.reply(w, r, http.StatusOK, names, err)
}

func (s *server) variablesConfig(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cfg, err := s.store.VariableSettings(r.Context(), id)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	list, err := s.store.AppVariables(r.Context(), id)
	if list == nil {
		list = []store.AppVariable{}
	}
	s.reply(w, r, http.StatusOK, map[string]any{"settings": cfg, "variables": list}, err)
}

func (s *server) setVariablesConfig(w http.ResponseWriter, r *http.Request) {
	var in project.VariableSettings
	if !s.readJSON(w, r, &in) {
		return
	}
	clean, fields := in.Clean()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	s.done(w, r, s.store.SetVariableSettings(r.Context(), pathID(r), clean))
}

func (s *server) variablesExport(w http.ResponseWriter, r *http.Request) {
	list, err := s.deploys.AppVariables(r.Context(), pathID(r))
	if list == nil {
		list = []project.AppVariable{}
	}
	s.reply(w, r, http.StatusOK, map[string]any{"variables": list}, err)
}

func (s *server) variable(w http.ResponseWriter, r *http.Request) {
	list, err := s.deploys.AppVariables(r.Context(), pathID(r))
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

func (s *server) setVariables(w http.ResponseWriter, r *http.Request) {
	var in struct{ Variables []variableInput }
	if !s.readJSON(w, r, &in) {
		return
	}
	parsed, fields := parseVariables(in.Variables)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	s.done(w, r, s.deploys.SetAppVariables(r.Context(), pathID(r), parsed))
}

func (s *server) replaceVariables(w http.ResponseWriter, r *http.Request) {
	var in struct{ Variables []variableInput }
	if !s.readJSON(w, r, &in) {
		return
	}
	parsed, fields := parseVariables(in.Variables)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	s.done(w, r, s.deploys.ReplaceAppVariables(r.Context(), pathID(r), parsed))
}

func (s *server) deleteVariable(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.store.DeleteVariable(r.Context(), pathID(r), r.PathValue("name")))
}
