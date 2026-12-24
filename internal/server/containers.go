package server

import (
	"context"
	"net/http"
	"strconv"

	"surn/internal/containers"
	"surn/internal/problem"
)

type containerHooks struct {
	List   func(ctx context.Context) ([]containers.Info, error)
	Action func(ctx context.Context, id, action string) error
	Logs   func(ctx context.Context, id string, tail int) (string, error)
}

func (s *server) containersHandler(w http.ResponseWriter, r *http.Request) {
	listFn := s.containerHooks.List
	if listFn == nil {
		listFn = containers.List
	}
	items, err := listFn(r.Context())
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, errorBody{Error: problem.DockerUnavailable})
		return
	}
	s.reply(w, r, http.StatusOK, items, nil)
}

func (s *server) containerActionHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	action := r.PathValue("action")
	if !containers.ValidTarget(id) {
		fieldError(w, "id", problem.FormInvalid)
		return
	}
	switch action {
	case "start", "stop", "restart", "remove":
	default:
		fieldError(w, "action", problem.FormInvalid)
		return
	}

	actFn := s.containerHooks.Action
	if actFn == nil {
		actFn = containers.Action
	}
	if err := actFn(r.Context(), id, action); err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid})
		return
	}
	s.audit(r, "container."+action, id, "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) containerLogsHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !containers.ValidTarget(id) {
		fieldError(w, "id", problem.FormInvalid)
		return
	}
	tail := 200
	if raw := r.URL.Query().Get("tail"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 1000 {
			tail = n
		}
	}
	logsFn := s.containerHooks.Logs
	if logsFn == nil {
		logsFn = containers.Logs
	}
	out, err := logsFn(r.Context(), id, tail)
	if err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid})
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"logs": out}, nil)
}
