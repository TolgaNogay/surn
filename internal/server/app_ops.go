package server

import (
	"net/http"
	"strconv"

	"surn/internal/problem"
	"surn/internal/project"
)

func (s *server) volumes(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Volumes(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) addVolume(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name      string `json:"name"`
		MountPath string `json:"mountPath"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	fields := map[string]problem.Code{}
	name, wrong := project.CleanSlug(in.Name)
	if wrong != "" {
		fields["name"] = wrong
	}
	mountPath, wrong := project.CleanMountPath(in.MountPath)
	if wrong != "" {
		fields["mountPath"] = wrong
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	appID := pathID(r)
	vol, err := s.store.AddVolume(r.Context(), appID, name, mountPath)
	if err == nil {
		s.audit(r, "volume.add", strconv.FormatInt(appID, 10), name+":"+mountPath)
	}
	s.reply(w, r, http.StatusCreated, vol, err)
}

func (s *server) deleteVolume(w http.ResponseWriter, r *http.Request) {
	volID, _ := strconv.ParseInt(r.PathValue("volId"), 10, 64)
	if volID <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	appID := pathID(r)
	ctx, cancel := finishing(r)
	defer cancel()
	err := s.deploys.DeleteVolume(ctx, appID, volID)
	if err == nil {
		s.audit(r, "volume.delete", strconv.FormatInt(appID, 10), strconv.FormatInt(volID, 10))
	}
	s.done(w, r, err)
}

func (s *server) updateHealth(w http.ResponseWriter, r *http.Request) {
	var in struct {
		HealthPath    string `json:"healthPath"`
		HealthTimeout int    `json:"healthTimeout"`
		HealthMode    string `json:"healthMode"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	p, timeout, fields := project.CleanHealth(in.HealthPath, in.HealthTimeout)
	if in.HealthMode != "" && in.HealthMode != "http" && in.HealthMode != "tcp" {
		fields["healthMode"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	appID := pathID(r)
	var err error
	if in.HealthMode != "" {
		err = s.store.UpdateAppHealthWithMode(r.Context(), appID, p, timeout, in.HealthMode)
	} else {
		err = s.store.UpdateAppHealth(r.Context(), appID, p, timeout)
	}
	if err == nil {
		s.audit(r, "health.update", strconv.FormatInt(appID, 10), p)
	}
	s.done(w, r, err)
}

func (s *server) updateLimits(w http.ResponseWriter, r *http.Request) {
	var in struct {
		MemoryMB  int     `json:"memoryMb"`
		CPUs      float64 `json:"cpus"`
		PidsLimit int     `json:"pidsLimit"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if fields := project.CleanLimits(in.MemoryMB, in.CPUs, in.PidsLimit); len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	appID := pathID(r)
	err := s.store.UpdateAppLimits(r.Context(), appID, in.MemoryMB, in.CPUs, in.PidsLimit)
	if err == nil {
		s.audit(r, "limits.update", strconv.FormatInt(appID, 10), "")
	}
	s.done(w, r, err)
}
