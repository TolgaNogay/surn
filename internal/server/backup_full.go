package server

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/problem"
	"surn/internal/store"
)

const maxFullUploadBytes int64 = 2 << 30 // 2 GiB upload cap

type fullBackupOverview struct {
	Executions      []store.FullBackupExecution `json:"executions"`
	TotalExecutions int                         `json:"totalExecutions"`
	Summary         store.FullBackupSummary     `json:"summary"`
	S3Ready         bool                        `json:"s3Ready"`
	MailEnabled     bool                        `json:"mailEnabled"`
}

func (s *server) resolveFullBackupHooks() backup.FullHooks {
	hooks := s.fullBackupHooks
	if hooks.S3Uploader == nil && s.backupHooks.S3Uploader != nil {
		hooks.S3Uploader = s.backupHooks.S3Uploader
	}
	if hooks.S3Deleter == nil && s.backupHooks.S3Deleter != nil {
		hooks.S3Deleter = s.backupHooks.S3Deleter
	}
	if hooks.Client == nil {
		hooks.Client = s.backupHooks.Client
	}
	if hooks.BackupVolume == nil && s.deploys != nil {
		hooks.BackupVolume = s.deploys.BackupVolumeRaw
	}
	if hooks.RestoreVolume == nil && s.deploys != nil {
		hooks.RestoreVolume = s.deploys.RestoreVolumeRaw
	}
	if hooks.BackupMailVolume == nil {
		hooks.BackupMailVolume = func(ctx context.Context, out io.Writer) error {
			return streamNamedDockerVolumeBackup(ctx, "surn-mail-data", out)
		}
	}
	if hooks.RestoreMailVolume == nil {
		hooks.RestoreMailVolume = func(ctx context.Context, in io.Reader) error {
			return streamNamedDockerVolumeRestore(ctx, "surn-mail-data", in)
		}
	}
	return hooks
}

func streamNamedDockerVolumeBackup(ctx context.Context, volumeName string, out io.Writer) error {
	if _, err := exec.CommandContext(ctx, "docker", "volume", "inspect", volumeName).CombinedOutput(); err != nil {
		return err
	}
	cmd := exec.CommandContext(ctx, "docker", "run", "--rm", "--network", "none", "--read-only",
		"--mount", "type=volume,src="+volumeName+",dst=/data,readonly",
		"busybox:1.37", "sh", "-eu", "-c", "cd /data; tar czf - .")
	cmd.Stdout = out
	return cmd.Run()
}

func streamNamedDockerVolumeRestore(ctx context.Context, volumeName string, in io.Reader) error {
	if _, err := exec.CommandContext(ctx, "docker", "volume", "inspect", volumeName).CombinedOutput(); err != nil {
		if _, cErr := exec.CommandContext(ctx, "docker", "volume", "create", volumeName).CombinedOutput(); cErr != nil {
			return cErr
		}
	}
	cmd := exec.CommandContext(ctx, "docker", "run", "--rm", "-i", "--network", "none", "--read-only",
		"--mount", "type=volume,src="+volumeName+",dst=/data",
		"busybox:1.37", "sh", "-eu", "-c", "find /data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +; cd /data; tar xzpf -")
	cmd.Stdin = in
	return cmd.Run()
}

func (s *server) buildFullBackupOverview(ctx context.Context, limit, offset int) (fullBackupOverview, error) {
	execs, total, err := s.store.FullBackupExecutions(ctx, limit, offset)
	if err != nil {
		return fullBackupOverview{}, err
	}
	summary, err := s.store.FullBackupSummaryCounts(ctx)
	if err != nil {
		return fullBackupOverview{}, err
	}
	cfg, err := s.store.BackupSettings(ctx)
	if err != nil {
		return fullBackupOverview{}, err
	}
	mailCfg, mailErr := s.store.MailService(ctx)
	return fullBackupOverview{
		Executions:      execs,
		TotalExecutions: total,
		Summary:         summary,
		S3Ready:         cfg.S3Enabled && cfg.S3Validated && len(cfg.SealedS3Secret) > 0,
		MailEnabled:     mailErr == nil && mailCfg.Enabled,
	}, nil
}

func (s *server) fullBackupsHandler(w http.ResponseWriter, r *http.Request) {
	limit, offset := parsePageParams(r)
	out, err := s.buildFullBackupOverview(r.Context(), limit, offset)
	s.reply(w, r, http.StatusOK, out, err)
}

func (s *server) runFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IncludeDB      bool `json:"includeDb"`
		IncludeSecrets bool `json:"includeSecrets"`
		IncludeMail    bool `json:"includeMail"`
		IncludeVolumes bool `json:"includeVolumes"`
		UploadToS3     bool `json:"uploadToS3"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if !in.IncludeDB && !in.IncludeSecrets && !in.IncludeMail && !in.IncludeVolumes {
		fieldError(w, "includeDb", problem.FormInvalid)
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Minute)
	defer cancel()

	exec, err := backup.RunFull(ctx, s.store, s.dataDir, backup.FullBackupOptions{
		IncludeDB:      in.IncludeDB,
		IncludeSecrets: in.IncludeSecrets,
		IncludeMail:    in.IncludeMail,
		IncludeVolumes: in.IncludeVolumes,
		UploadToS3:     in.UploadToS3,
	}, s.resolveFullBackupHooks())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "backup.full.create", fmt.Sprint(exec.ID), exec.Archive)
	s.reply(w, r, http.StatusCreated, exec, nil)
}

func (s *server) downloadFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	exec, err := s.store.FullBackupExecution(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if !exec.LocalAvailable || exec.LocalPath == "" {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	p, err := backup.SafeFullBackupPath(s.dataDir, exec.LocalPath)
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	f, err := os.Open(p)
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
	w.Header().Set("Content-Type", "application/gzip")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, exec.Archive))
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, exec.Archive, info.ModTime(), f)
}

func (s *server) inspectFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	exec, err := s.store.FullBackupExecution(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if !exec.LocalAvailable || exec.LocalPath == "" {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	p, err := backup.SafeFullBackupPath(s.dataDir, exec.LocalPath)
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	res, err := backup.InspectFullBackup(p)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, problem.FormInvalid)
		return
	}
	s.reply(w, r, http.StatusOK, res, nil)
}

func (s *server) saveUploadedArchiveToTemp(r *http.Request) (string, error) {
	r.Body = http.MaxBytesReader(nil, r.Body, maxFullUploadBytes)
	if err := r.ParseMultipartForm(16 << 20); err != nil {
		return "", err
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		return "", err
	}
	defer file.Close()
	tmp, err := os.CreateTemp("", "surn-full-upload-*.tar.gz")
	if err != nil {
		return "", err
	}
	tmpPath := tmp.Name()
	_, copyErr := io.Copy(tmp, file)
	closeErr := tmp.Close()
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(tmpPath)
		if copyErr != nil {
			return "", copyErr
		}
		return "", closeErr
	}
	return tmpPath, nil
}

func (s *server) inspectUploadedFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	tmpPath, err := s.saveUploadedArchiveToTemp(r)
	if err != nil {
		fieldError(w, "file", problem.FormInvalid)
		return
	}
	defer os.Remove(tmpPath)
	res, err := backup.InspectFullBackup(tmpPath)
	if err != nil {
		writeError(w, http.StatusUnprocessableEntity, problem.FormInvalid)
		return
	}
	s.reply(w, r, http.StatusOK, res, nil)
}

func (s *server) restoreFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	var in struct {
		Password       string `json:"password"`
		RestoreDB      bool   `json:"restoreDb"`
		RestoreSecrets bool   `json:"restoreSecrets"`
		RestoreMail    bool   `json:"restoreMail"`
		RestoreVolumes bool   `json:"restoreVolumes"`
	}
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	if !in.RestoreDB && !in.RestoreSecrets && !in.RestoreMail && !in.RestoreVolumes {
		fieldError(w, "restoreDb", problem.FormInvalid)
		return
	}
	exec, err := s.store.FullBackupExecution(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	p, err := backup.SafeFullBackupPath(s.dataDir, exec.LocalPath)
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Minute)
	defer cancel()
	res, err := backup.RestoreFullBackup(ctx, s.store, s.dataDir, p, backup.FullRestoreOptions{
		RestoreDB:      in.RestoreDB,
		RestoreSecrets: in.RestoreSecrets,
		RestoreMail:    in.RestoreMail,
		RestoreVolumes: in.RestoreVolumes,
	}, s.resolveFullBackupHooks())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "backup.full.restore", fmt.Sprint(id), fmt.Sprintf("safety:%d entries:%d", res.SafetyBackup.ID, res.RestoredEntries))
	s.reply(w, r, http.StatusOK, res, nil)
}

func parseFormBool(r *http.Request, key string) bool {
	v := strings.TrimSpace(strings.ToLower(r.FormValue(key)))
	return v == "true" || v == "1" || v == "on"
}

func (s *server) restoreUploadedFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	tmpPath, err := s.saveUploadedArchiveToTemp(r)
	if err != nil {
		fieldError(w, "file", problem.FormInvalid)
		return
	}
	defer os.Remove(tmpPath)

	if !s.confirmPassword(w, r, r.FormValue("password")) {
		return
	}
	opts := backup.FullRestoreOptions{
		RestoreDB:      parseFormBool(r, "restoreDb"),
		RestoreSecrets: parseFormBool(r, "restoreSecrets"),
		RestoreMail:    parseFormBool(r, "restoreMail"),
		RestoreVolumes: parseFormBool(r, "restoreVolumes"),
	}
	if !opts.RestoreDB && !opts.RestoreSecrets && !opts.RestoreMail && !opts.RestoreVolumes {
		fieldError(w, "restoreDb", problem.FormInvalid)
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 30*time.Minute)
	defer cancel()
	res, err := backup.RestoreFullBackup(ctx, s.store, s.dataDir, tmpPath, opts, s.resolveFullBackupHooks())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "backup.full.restore_upload", "upload", fmt.Sprintf("safety:%d entries:%d", res.SafetyBackup.ID, res.RestoredEntries))
	s.reply(w, r, http.StatusOK, res, nil)
}

func (s *server) deleteFullBackupHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	exec, err := s.store.FullBackupExecution(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if exec.LocalPath != "" {
		if p, err := backup.SafeFullBackupPath(s.dataDir, exec.LocalPath); err == nil {
			err = os.Remove(p)
			if err != nil && !errors.Is(err, os.ErrNotExist) {
				internalError(w, r, err)
				return
			}
		}
	}
	if exec.S3Available && exec.S3Key != "" {
		cfg, cfgErr := s.store.BackupSettings(r.Context())
		if cfgErr != nil {
			internalError(w, r, cfgErr)
			return
		}
		if len(cfg.SealedS3Secret) == 0 {
			internalError(w, r, errors.New("S3 backup credentials are unavailable"))
			return
		}
		secret, secErr := auth.Unseal(s.dataDir, "backup:s3", cfg.SealedS3Secret)
		if secErr != nil {
			internalError(w, r, secErr)
			return
		}
		hooks := s.resolveFullBackupHooks()
		s3Cfg := backup.S3Config{
			Endpoint:       cfg.S3Endpoint,
			Region:         cfg.S3Region,
			Bucket:         cfg.S3Bucket,
			Prefix:         cfg.S3Prefix,
			AccessKey:      cfg.S3AccessKey,
			SecretKey:      string(secret),
			ForcePathStyle: cfg.S3ForcePathStyle,
		}
		delFn := hooks.S3Deleter
		if delFn == nil {
			delFn = func(ctx context.Context, c backup.S3Config, key string) error {
				return backup.DeleteS3(ctx, hooks.Client, c, key)
			}
		}
		if err := delFn(r.Context(), s3Cfg, exec.S3Key); err != nil {
			internalError(w, r, err)
			return
		}
	}
	if err := s.store.DeleteFullBackupExecution(r.Context(), id); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "backup.full.delete", fmt.Sprint(id), exec.Archive)
	w.WriteHeader(http.StatusNoContent)
}
