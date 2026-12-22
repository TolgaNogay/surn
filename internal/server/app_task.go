package server

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"time"

	"surn/internal/backup"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func taskID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("taskId"), 10, 64)
	return id
}
func (s *server) appTasks(w http.ResponseWriter, r *http.Request) {
	tasks, err := s.store.AppTasks(r.Context(), pathID(r))
	if err != nil {
		s.done(w, r, err)
		return
	}
	runs, err := s.store.AppTaskRuns(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, map[string]any{"tasks": tasks, "runs": runs}, err)
}
func (s *server) saveAppTask(w http.ResponseWriter, r *http.Request) {
	appID := pathID(r)
	app, err := s.store.App(r.Context(), appID)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if app.ServerID != 0 || app.SourceType == "compose" {
		writeError(w, http.StatusConflict, "task_unsupported")
		return
	}
	var in store.AppTask
	if !s.readJSON(w, r, &in) {
		return
	}
	in.ID = taskID(r)
	in.AppID = appID
	fields := map[string]problem.Code{}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fields["name"] = wrong
	}
	in.Name = name
	in.Command = strings.TrimSpace(in.Command)
	in.Cron = strings.TrimSpace(in.Cron)
	in.Timezone = strings.TrimSpace(in.Timezone)
	if in.Command == "" || len(in.Command) > 8192 || strings.ContainsRune(in.Command, 0) {
		fields["command"] = problem.FormInvalid
	}
	if len(in.Cron) > 128 || !backup.ValidCron(in.Cron) {
		fields["cron"] = problem.CronInvalid
	}
	if _, err := time.LoadLocation(in.Timezone); err != nil || in.Timezone == "" {
		fields["timezone"] = problem.TimezoneInvalid
	}
	if in.TimeoutSec < 5 || in.TimeoutSec > 3600 {
		fields["timeoutSec"] = problem.LimitsInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	if r.Method == http.MethodPut && in.ID <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	result, err := s.store.SaveAppTask(r.Context(), in)
	status := http.StatusOK
	if r.Method == http.MethodPost {
		status = http.StatusCreated
	}
	if err == nil {
		s.audit(r, "app.task.save", strconv.FormatInt(appID, 10), strconv.FormatInt(result.ID, 10))
	}
	s.reply(w, r, status, result, err)
}
func (s *server) deleteAppTask(w http.ResponseWriter, r *http.Request) {
	err := s.store.DeleteAppTask(r.Context(), pathID(r), taskID(r))
	if err == nil {
		s.audit(r, "app.task.delete", strconv.FormatInt(pathID(r), 10), strconv.FormatInt(taskID(r), 10))
	}
	s.done(w, r, err)
}
func (s *server) runAppTask(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), time.Hour+10*time.Second)
	defer cancel()
	result, err := s.deploys.ExecuteAppTask(ctx, pathID(r), taskID(r), 0, 0)
	if err == nil {
		s.audit(r, "app.task.run", strconv.FormatInt(pathID(r), 10), strconv.FormatInt(taskID(r), 10))
	}
	s.reply(w, r, http.StatusOK, result, err)
}
