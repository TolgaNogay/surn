package server

import (
	"errors"
	"net/http"
	"time"

	"surn/internal/problem"
	"surn/internal/updater"
)

func (s *server) updateJobStatus(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	status := updater.Status{CurrentVersion: currentPanelVersion}
	if s.updater != nil {
		status = s.updater.Status()
	}
	writeJSON(w, http.StatusOK, status)
}

func (s *server) startUpdateJob(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct {
		ReleaseID   string `json:"releaseId"`
		ScheduledAt string `json:"scheduledAt"`
		Password    string `json:"password"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if !s.confirmPassword(w, r, in.Password) {
		return
	}
	version, ok := releaseVersion(in.ReleaseID)
	if !ok || !newerRelease(version, currentPanelVersion) {
		fieldError(w, "releaseId", problem.Code("update_invalid_release"))
		return
	}
	var at time.Time
	if in.ScheduledAt != "" {
		var err error
		at, err = time.Parse(time.RFC3339, in.ScheduledAt)
		if err != nil {
			fieldError(w, "scheduledAt", problem.Code("update_schedule_invalid"))
			return
		}
	}
	if s.updater == nil {
		writeError(w, http.StatusConflict, problem.Code("update_unsupported"))
		return
	}
	status, err := s.updater.Start(version, at)
	if err != nil {
		s.updateJobError(w, r, err)
		return
	}
	s.audit(r, "settings.updates.schedule", version, in.ScheduledAt)
	writeJSON(w, http.StatusAccepted, status)
}

func (s *server) cancelUpdateJob(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in struct {
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	if s.updater == nil {
		writeError(w, http.StatusConflict, problem.Code("update_unsupported"))
		return
	}
	status, err := s.updater.Cancel()
	if err != nil {
		s.updateJobError(w, r, err)
		return
	}
	s.audit(r, "settings.updates.cancel", "", "")
	writeJSON(w, http.StatusOK, status)
}

func (s *server) updateJobError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, updater.ErrUnsupported):
		writeError(w, http.StatusConflict, problem.Code("update_unsupported"))
	case errors.Is(err, updater.ErrBusy):
		writeError(w, http.StatusConflict, problem.Code("update_busy"))
	case errors.Is(err, updater.ErrNotScheduled):
		writeError(w, http.StatusConflict, problem.Code("update_not_scheduled"))
	case errors.Is(err, updater.ErrSchedule):
		fieldError(w, "scheduledAt", problem.Code("update_schedule_invalid"))
	case errors.Is(err, updater.ErrRelease):
		fieldError(w, "releaseId", problem.Code("update_invalid_release"))
	default:
		internalError(w, r, err)
	}
}
