package server

import (
	"errors"
	"fmt"
	"net/http"
	"path"
	"slices"
	"strings"

	"surn/internal/docker"
	"surn/internal/monitor"
	"surn/internal/problem"
)

const maxFileDownloadBytes = 25 << 20

func (s *server) appTerminal(w http.ResponseWriter, r *http.Request) {
	if !s.panelRequest(r) {
		writeError(w, http.StatusForbidden, problem.CrossOrigin)
		return
	}
	if _, ok := s.session(w, r); !ok {
		return
	}
	a, err := s.store.App(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	if a.Live == 0 {
		writeError(w, http.StatusConflict, problem.NotDeployed)
		return
	}
	instance, err := s.store.InstanceID(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	expectedName := fmt.Sprintf("surn-%s-%d", instance, a.Live)
	targets, err := terminalTargets(r.Context())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, problem.DockerUnavailable)
		return
	}
	idx := slices.IndexFunc(targets, func(t terminalTarget) bool { return t.Name == expectedName })
	if idx < 0 {
		writeError(w, http.StatusConflict, problem.NotDeployed)
		return
	}
	writeJSON(w, http.StatusOK, targets[idx])
}

func (s *server) appUsage(w http.ResponseWriter, r *http.Request) {
	a, err := s.store.App(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	instance, err := s.store.InstanceID(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	current, containers, ready := s.monitor.Latest()
	var matched *monitor.Container
	if a.Live != 0 {
		expectedName := fmt.Sprintf("surn-%s-%d", instance, a.Live)
		for i := range containers {
			if containers[i].Name == expectedName {
				row := containers[i]
				matched = &row
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"appId":     a.ID,
		"running":   matched != nil,
		"docker":    ready,
		"sample":    current,
		"container": matched,
		"limits": map[string]any{
			"memoryMb":  a.MemoryMB,
			"cpus":      a.CPUs,
			"pidsLimit": a.PidsLimit,
		},
	})
}

func (s *server) appFiles(w http.ResponseWriter, r *http.Request) {
	clean, ok := docker.CleanContainerPath(r.URL.Query().Get("path"))
	if !ok {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	entries, err := s.deploys.ListFiles(r.Context(), pathID(r), clean)
	switch {
	case err == nil:
		writeJSON(w, http.StatusOK, map[string]any{"path": clean, "files": entries})
	case errors.Is(err, docker.ErrFileNotFound):
		writeError(w, http.StatusNotFound, problem.FileNotFound)
	case errors.Is(err, docker.ErrNotADirectory):
		writeError(w, http.StatusUnprocessableEntity, problem.NotADirectory)
	case errors.Is(err, docker.ErrFileTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, problem.FileTooLarge)
	default:
		s.reply(w, r, 0, nil, err)
	}
}

func (s *server) downloadAppFile(w http.ResponseWriter, r *http.Request) {
	clean, ok := docker.CleanContainerPath(r.URL.Query().Get("path"))
	if !ok || clean == "/" {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	data, err := s.deploys.ReadFile(r.Context(), pathID(r), clean, maxFileDownloadBytes)
	switch {
	case err == nil:
		name := strings.ReplaceAll(path.Base(clean), `"`, "")
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(data)
	case errors.Is(err, docker.ErrFileNotFound):
		writeError(w, http.StatusNotFound, problem.FileNotFound)
	case errors.Is(err, docker.ErrNotADirectory):
		writeError(w, http.StatusUnprocessableEntity, problem.NotADirectory)
	case errors.Is(err, docker.ErrFileTooLarge):
		writeError(w, http.StatusRequestEntityTooLarge, problem.FileTooLarge)
	default:
		s.reply(w, r, 0, nil, err)
	}
}
