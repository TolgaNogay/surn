package server

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"strconv"
	"time"

	"surn/internal/problem"
)

func (s *server) appBackups(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.AppBackups(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) createAppBackup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		VolumeID int64 `json:"volumeId"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 10*time.Minute)
	defer cancel()
	b, err := s.deploys.CreateAppBackup(ctx, pathID(r), in.VolumeID)
	if err == nil {
		s.audit(r, "app.backup.create", fmt.Sprint(pathID(r)), fmt.Sprint(b.ID))
	}
	s.reply(w, r, http.StatusCreated, b, err)
}

func backupID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("backupId"), 10, 64)
	return id
}

func (s *server) restoreAppBackup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Password string `json:"password"`
	}
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 10*time.Minute)
	defer cancel()
	safety, err := s.deploys.RestoreAppBackup(ctx, pathID(r), backupID(r))
	if err == nil {
		s.audit(r, "app.backup.restore", fmt.Sprint(pathID(r)), fmt.Sprintf("backup:%d safety:%d", backupID(r), safety.ID))
	}
	s.reply(w, r, http.StatusOK, safety, err)
}

func (s *server) verifyAppBackup(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 10*time.Minute)
	defer cancel()
	appID, id := pathID(r), backupID(r)
	if err := s.deploys.VerifyAppBackup(ctx, appID, id); err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.audit(r, "app.backup.verify", fmt.Sprint(appID), fmt.Sprint(id))
	s.reply(w, r, http.StatusOK, map[string]any{"backupId": id, "verified": true, "verifiedAt": time.Now().Unix()}, nil)
}

func (s *server) downloadAppBackup(w http.ResponseWriter, r *http.Request) {
	b, err := s.store.AppBackup(r.Context(), pathID(r), backupID(r))
	if err != nil {
		s.done(w, r, err)
		return
	}
	f, err := os.Open(s.deploys.AppBackupPath(b.AppID, b.ID))
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		internalError(w, r, err)
		return
	}
	name := fmt.Sprintf("app-%d-volume-%d-backup-%d.tar.gz", b.AppID, b.VolumeID, b.ID)
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, name, info.ModTime(), f)
}

func (s *server) deleteAppBackup(w http.ResponseWriter, r *http.Request) {
	err := s.deploys.DeleteAppBackup(r.Context(), pathID(r), backupID(r))
	if err == nil {
		s.audit(r, "app.backup.delete", fmt.Sprint(pathID(r)), fmt.Sprint(backupID(r)))
	}
	s.done(w, r, err)
}
