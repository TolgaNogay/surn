package server

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/problem"
	"surn/internal/store"
)

type backupRetentionView struct {
	BackupsToKeep int `json:"backupsToKeep"`
	DaysToKeep    int `json:"daysToKeep"`
	MaxStorageGB  int `json:"maxStorageGb"`
}

type backupS3View struct {
	Enabled        bool   `json:"enabled"`
	Endpoint       string `json:"endpoint"`
	Region         string `json:"region"`
	Bucket         string `json:"bucket"`
	Prefix         string `json:"prefix"`
	AccessKey      string `json:"accessKey"`
	HasSecretKey   bool   `json:"hasSecretKey"`
	ForcePathStyle bool   `json:"forcePathStyle"`
	Validated      bool   `json:"validated"`
	ValidatedAt    int64  `json:"validatedAt"`
}

type backupSettingsView struct {
	InstanceName         string                  `json:"instanceName"`
	Description          string                  `json:"description"`
	InstanceUUID         string                  `json:"instanceUuid"`
	User                 string                  `json:"user"`
	Enabled              bool                    `json:"enabled"`
	Frequency            string                  `json:"frequency"`
	Timezone             string                  `json:"timezone"`
	TimeoutSec           int                     `json:"timeoutSec"`
	MissingAlertAfterSec int                     `json:"missingAlertAfterSec"`
	S3                   backupS3View            `json:"s3"`
	LocalRetention       backupRetentionView     `json:"localRetention"`
	S3Retention          backupRetentionView     `json:"s3Retention"`
	BackupBeforeUpdate   bool                    `json:"backupBeforeUpdate"`
	UpdatedAt            int64                   `json:"updatedAt"`
	Now                  int64                   `json:"now"`
	Executions           []store.BackupExecution `json:"executions"`
	TotalExecutions      int                     `json:"totalExecutions"`
}

func (s *server) buildBackupView(r *http.Request, limit, offset int) (backupSettingsView, error) {
	cfg, err := s.store.BackupSettings(r.Context())
	if err != nil {
		return backupSettingsView{}, err
	}
	execs, total, err := s.store.BackupExecutions(r.Context(), limit, offset)
	if err != nil {
		return backupSettingsView{}, err
	}
	return backupSettingsView{
		InstanceName:         "surn-db",
		Description:          "Surn SQLite database",
		InstanceUUID:         cfg.InstanceUUID,
		User:                 "surn",
		Enabled:              cfg.Enabled,
		Frequency:            cfg.Frequency,
		Timezone:             cfg.Timezone,
		TimeoutSec:           cfg.TimeoutSec,
		MissingAlertAfterSec: cfg.MissingAlertAfterSec,
		S3: backupS3View{
			Enabled:        cfg.S3Enabled,
			Endpoint:       cfg.S3Endpoint,
			Region:         cfg.S3Region,
			Bucket:         cfg.S3Bucket,
			Prefix:         cfg.S3Prefix,
			AccessKey:      cfg.S3AccessKey,
			HasSecretKey:   len(cfg.SealedS3Secret) > 0,
			ForcePathStyle: cfg.S3ForcePathStyle,
			Validated:      cfg.S3Validated,
			ValidatedAt:    cfg.S3ValidatedAt,
		},
		LocalRetention: backupRetentionView{
			BackupsToKeep: cfg.LocalBackupsToKeep,
			DaysToKeep:    cfg.LocalDaysToKeep,
			MaxStorageGB:  cfg.LocalMaxStorageGB,
		},
		S3Retention: backupRetentionView{
			BackupsToKeep: cfg.S3BackupsToKeep,
			DaysToKeep:    cfg.S3DaysToKeep,
			MaxStorageGB:  cfg.S3MaxStorageGB,
		},
		BackupBeforeUpdate: cfg.BackupBeforeUpdate,
		UpdatedAt:          cfg.UpdatedAt,
		Now:                time.Now().Unix(),
		Executions:         execs,
		TotalExecutions:    total,
	}, nil
}

func parsePageParams(r *http.Request) (int, int) {
	limit := 10
	offset := 0
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 && n <= 100 {
			limit = n
		}
	}
	if raw := r.URL.Query().Get("offset"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}
	return limit, offset
}

func (s *server) backupSettingsHandler(w http.ResponseWriter, r *http.Request) {
	limit, offset := parsePageParams(r)
	view, err := s.buildBackupView(r, limit, offset)
	s.reply(w, r, http.StatusOK, view, err)
}

type backupSettingsInput struct {
	Enabled              *bool                `json:"enabled"`
	Frequency            string               `json:"frequency"`
	Timezone             string               `json:"timezone"`
	TimeoutSec           int                  `json:"timeoutSec"`
	MissingAlertAfterSec int                  `json:"missingAlertAfterSec"`
	S3Enabled            *bool                `json:"s3Enabled"`
	LocalRetention       *backupRetentionView `json:"localRetention"`
	S3Retention          *backupRetentionView `json:"s3Retention"`
	BackupBeforeUpdate   *bool                `json:"backupBeforeUpdate"`
}

func (s *server) saveBackupSettingsHandler(w http.ResponseWriter, r *http.Request) {
	var in backupSettingsInput
	if !s.readJSON(w, r, &in) {
		return
	}
	cur, err := s.store.BackupSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}

	freq := strings.TrimSpace(in.Frequency)
	if freq == "" {
		freq = cur.Frequency
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = cur.Timezone
	}

	fields := make(map[string]problem.Code)
	if !backup.ValidCron(freq) {
		fields["frequency"] = problem.CronInvalid
	}
	if _, err := time.LoadLocation(tz); err != nil {
		fields["timezone"] = problem.TimezoneInvalid
	}
	if in.TimeoutSec < 60 || in.TimeoutSec > 86400 {
		fields["timeoutSec"] = problem.LimitsInvalid
	}
	if in.MissingAlertAfterSec < 0 || in.MissingAlertAfterSec > 604800 {
		fields["missingAlertAfterSec"] = problem.LimitsInvalid
	}

	checkRetention := func(prefix string, v *backupRetentionView) {
		if v == nil {
			return
		}
		if v.BackupsToKeep < 0 || v.BackupsToKeep > 10000 {
			fields[prefix+"BackupsToKeep"] = problem.LimitsInvalid
		}
		if v.DaysToKeep < 0 || v.DaysToKeep > 3650 {
			fields[prefix+"DaysToKeep"] = problem.LimitsInvalid
		}
		if v.MaxStorageGB < 0 || v.MaxStorageGB > 100000 {
			fields[prefix+"MaxStorageGb"] = problem.LimitsInvalid
		}
	}
	checkRetention("local", in.LocalRetention)
	checkRetention("s3", in.S3Retention)

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	cur.Frequency = freq
	cur.Timezone = tz
	cur.TimeoutSec = in.TimeoutSec
	cur.MissingAlertAfterSec = in.MissingAlertAfterSec
	if in.Enabled != nil {
		cur.Enabled = *in.Enabled
	}
	if in.S3Enabled != nil && cur.S3Validated {
		cur.S3Enabled = *in.S3Enabled
	}
	if in.LocalRetention != nil {
		cur.LocalBackupsToKeep = in.LocalRetention.BackupsToKeep
		cur.LocalDaysToKeep = in.LocalRetention.DaysToKeep
		cur.LocalMaxStorageGB = in.LocalRetention.MaxStorageGB
	}
	if in.S3Retention != nil {
		cur.S3BackupsToKeep = in.S3Retention.BackupsToKeep
		cur.S3DaysToKeep = in.S3Retention.DaysToKeep
		cur.S3MaxStorageGB = in.S3Retention.MaxStorageGB
	}
	if in.BackupBeforeUpdate != nil {
		cur.BackupBeforeUpdate = *in.BackupBeforeUpdate
	}

	now := time.Now()
	saved, err := s.store.SaveBackupSettings(r.Context(), cur, now)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	_ = backup.EnforceRetention(r.Context(), s.store, s.dataDir, saved, now.UTC(), s.backupHooks)

	s.audit(r, "settings.backup.update", saved.Frequency, "")
	view, err := s.buildBackupView(r, 10, 0)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) runBackupNowHandler(w http.ResponseWriter, r *http.Request) {
	exec, err := backup.RunOnce(r.Context(), s.store, s.dataDir, s.backupHooks)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "settings.backup.run", exec.Archive, exec.Status)
	view, err := s.buildBackupView(r, 10, 0)
	s.reply(w, r, http.StatusOK, view, err)
}

type backupS3Input struct {
	Enabled        bool   `json:"enabled"`
	Endpoint       string `json:"endpoint"`
	Region         string `json:"region"`
	Bucket         string `json:"bucket"`
	Prefix         string `json:"prefix"`
	AccessKey      string `json:"accessKey"`
	SecretKey      string `json:"secretKey"`
	ForcePathStyle bool   `json:"forcePathStyle"`
}

func (s *server) saveBackupS3Handler(w http.ResponseWriter, r *http.Request) {
	var in backupS3Input
	if !s.readJSON(w, r, &in) {
		return
	}
	cur, err := s.store.BackupSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}

	in.Endpoint = strings.TrimRight(strings.TrimSpace(in.Endpoint), "/")
	in.Region = strings.TrimSpace(in.Region)
	if in.Region == "" {
		in.Region = "us-east-1"
	}
	in.Bucket = strings.Trim(strings.TrimSpace(in.Bucket), "/")
	in.Prefix = strings.Trim(strings.TrimSpace(in.Prefix), "/")
	in.AccessKey = strings.TrimSpace(in.AccessKey)
	in.SecretKey = strings.TrimSpace(in.SecretKey)

	fields := make(map[string]problem.Code)
	u, err := url.Parse(in.Endpoint)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		fields["endpoint"] = problem.PanelURLInvalid
	}
	if in.Bucket == "" {
		fields["bucket"] = problem.NameMissing
	}
	if in.AccessKey == "" {
		fields["accessKey"] = problem.ClientIDMissing
	}
	if in.SecretKey == "" && len(cur.SealedS3Secret) == 0 {
		fields["secretKey"] = problem.ClientSecretMissing
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedSecret := cur.SealedS3Secret
	secretChanged := false
	if in.SecretKey != "" {
		sealedSecret, err = auth.Seal(s.dataDir, "backup:s3", []byte(in.SecretKey))
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
		secretChanged = true
	}

	configChanged := secretChanged ||
		cur.S3Endpoint != in.Endpoint ||
		cur.S3Region != in.Region ||
		cur.S3Bucket != in.Bucket ||
		cur.S3AccessKey != in.AccessKey ||
		cur.S3ForcePathStyle != in.ForcePathStyle

	cur.S3Endpoint = in.Endpoint
	cur.S3Region = in.Region
	cur.S3Bucket = in.Bucket
	cur.S3Prefix = in.Prefix
	cur.S3AccessKey = in.AccessKey
	cur.SealedS3Secret = sealedSecret
	cur.S3ForcePathStyle = in.ForcePathStyle
	if configChanged {
		cur.S3Validated = false
		cur.S3ValidatedAt = 0
		cur.S3Enabled = false
	} else {
		cur.S3Enabled = in.Enabled && cur.S3Validated
	}

	if _, err := s.store.SaveBackupSettings(r.Context(), cur, time.Now()); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "settings.backup.s3.update", cur.S3Bucket, "")
	view, err := s.buildBackupView(r, 10, 0)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) validateBackupS3Handler(w http.ResponseWriter, r *http.Request) {
	cur, err := s.store.BackupSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	if cur.S3Endpoint == "" || cur.S3Bucket == "" || cur.S3AccessKey == "" || len(cur.SealedS3Secret) == 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid})
		return
	}
	secret, err := auth.Unseal(s.dataDir, "backup:s3", cur.SealedS3Secret)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s3Cfg := backup.S3Config{
		Endpoint:       cur.S3Endpoint,
		Region:         cur.S3Region,
		Bucket:         cur.S3Bucket,
		Prefix:         cur.S3Prefix,
		AccessKey:      cur.S3AccessKey,
		SecretKey:      string(secret),
		ForcePathStyle: cur.S3ForcePathStyle,
	}
	testFn := s.backupHooks.S3Tester
	if testFn == nil {
		testFn = func(ctx context.Context, cfg backup.S3Config) error {
			return backup.TestS3(ctx, s.backupHooks.Client, cfg)
		}
	}
	if err := testFn(r.Context(), s3Cfg); err != nil {
		cur.S3Validated = false
		cur.S3Enabled = false
		_, _ = s.store.SaveBackupSettings(r.Context(), cur, time.Now())
		writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
		return
	}

	now := time.Now()
	cur.S3Validated = true
	cur.S3ValidatedAt = now.Unix()
	cur.S3Enabled = true
	if _, err := s.store.SaveBackupSettings(r.Context(), cur, now); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "settings.backup.s3.validate", cur.S3Bucket, "")
	view, err := s.buildBackupView(r, 10, 0)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) applyStorageToBackupHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	st, err := s.store.StorageIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	cur, err := s.store.BackupSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	plainSecret, err := auth.Unseal(s.dataDir, "storage:secret", st.SealedSecret)
	if err != nil {
		internalError(w, r, err)
		return
	}
	sealedBackupSecret, err := auth.Seal(s.dataDir, "backup:s3", plainSecret)
	if err != nil {
		internalError(w, r, err)
		return
	}

	cur.S3Endpoint = st.Endpoint
	cur.S3Region = st.Region
	cur.S3Bucket = st.Bucket
	cur.S3Prefix = st.Prefix
	cur.S3AccessKey = st.AccessKey
	cur.SealedS3Secret = sealedBackupSecret
	cur.S3ForcePathStyle = st.ForcePathStyle
	cur.S3Validated = st.Validated
	cur.S3ValidatedAt = st.ValidatedAt
	cur.S3Enabled = st.Validated

	if _, err := s.store.SaveBackupSettings(r.Context(), cur, time.Now()); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "settings.backup.s3.from_integration", strconv.FormatInt(id, 10), st.Bucket)
	view, err := s.buildBackupView(r, 10, 0)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) backupS3SecretHandler(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.store.BackupSettings(r.Context())
	if err != nil || len(cfg.SealedS3Secret) == 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	plain, err := auth.Unseal(s.dataDir, "backup:s3", cfg.SealedS3Secret)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"secret": string(plain)}, nil)
}

func (s *server) backupExecutionsHandler(w http.ResponseWriter, r *http.Request) {
	limit, offset := parsePageParams(r)
	execs, total, err := s.store.BackupExecutions(r.Context(), limit, offset)
	s.reply(w, r, http.StatusOK, map[string]any{
		"executions":      execs,
		"totalExecutions": total,
	}, err)
}

func (s *server) downloadBackupHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	exec, err := s.store.BackupExecution(r.Context(), id)
	if err != nil || !exec.LocalAvailable {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	fullPath, err := backup.SafeLocalPath(s.dataDir, exec.LocalPath)
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	f, err := os.Open(fullPath)
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		writeError(w, http.StatusNotFound, problem.FileNotFound)
		return
	}
	name := strings.ReplaceAll(exec.Archive, `"`, "")
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, name, info.ModTime(), f)
}

func (s *server) deleteBackupExecutionHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusNotFound, problem.NotFound)
		return
	}
	exec, err := s.store.BackupExecution(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	if exec.LocalAvailable && exec.LocalPath != "" {
		if full, pathErr := backup.SafeLocalPath(s.dataDir, exec.LocalPath); pathErr == nil {
			_ = os.Remove(full)
		}
	}
	if exec.S3Available && exec.S3Key != "" {
		if cfg, cfgErr := s.store.BackupSettings(r.Context()); cfgErr == nil && len(cfg.SealedS3Secret) > 0 {
			if secret, secErr := auth.Unseal(s.dataDir, "backup:s3", cfg.SealedS3Secret); secErr == nil {
				s3Cfg := backup.S3Config{
					Endpoint:       cfg.S3Endpoint,
					Region:         cfg.S3Region,
					Bucket:         cfg.S3Bucket,
					Prefix:         cfg.S3Prefix,
					AccessKey:      cfg.S3AccessKey,
					SecretKey:      string(secret),
					ForcePathStyle: cfg.S3ForcePathStyle,
				}
				if s.backupHooks.S3Deleter != nil {
					_ = s.backupHooks.S3Deleter(r.Context(), s3Cfg, exec.S3Key)
				} else {
					_ = backup.DeleteS3(r.Context(), s.backupHooks.Client, s3Cfg, exec.S3Key)
				}
			}
		}
	}
	if err := s.store.MarkBackupDeleted(r.Context(), id); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "settings.backup.delete", exec.Archive, "")
	limit, offset := parsePageParams(r)
	view, err := s.buildBackupView(r, limit, offset)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) cleanFailedBackupsHandler(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.CleanFailedBackups(r.Context()); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "settings.backup.clean_failed", "", "")
	limit, offset := parsePageParams(r)
	view, err := s.buildBackupView(r, limit, offset)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) cleanDeletedBackupsHandler(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.CleanDeletedBackups(r.Context()); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "settings.backup.clean_deleted", "", "")
	limit, offset := parsePageParams(r)
	view, err := s.buildBackupView(r, limit, offset)
	s.reply(w, r, http.StatusOK, view, err)
}
