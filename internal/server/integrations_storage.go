package server

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type storageIntegrationInput struct {
	Name           string `json:"name"`
	Provider       string `json:"provider"`
	Endpoint       string `json:"endpoint"`
	Region         string `json:"region"`
	Bucket         string `json:"bucket"`
	Prefix         string `json:"prefix"`
	AccessKey      string `json:"accessKey"`
	SecretKey      string `json:"secretKey"`
	ForcePathStyle bool   `json:"forcePathStyle"`
}

func normalizeStorageInput(in storageIntegrationInput, requireSecret bool) (storageIntegrationInput, map[string]problem.Code) {
	in.Name = strings.TrimSpace(in.Name)
	in.Provider = strings.TrimSpace(in.Provider)
	switch in.Provider {
	case "s3", "r2", "minio", "spaces", "b2", "other":
	default:
		in.Provider = "s3"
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
	if _, wrong := project.CleanName(in.Name); wrong != "" {
		fields["name"] = wrong
	}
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
	if requireSecret && in.SecretKey == "" {
		fields["secretKey"] = problem.ClientSecretMissing
	}
	return in, fields
}

func (s *server) storageIntegrationsHandler(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.StorageIntegrations(r.Context())
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) createStorageIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	var raw storageIntegrationInput
	if !s.readJSON(w, r, &raw) {
		return
	}
	in, fields := normalizeStorageInput(raw, true)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedSecret, err := auth.Seal(s.dataDir, "storage:secret", []byte(in.SecretKey))
	if err != nil {
		internalError(w, r, err)
		return
	}

	created, err := s.store.CreateStorageIntegration(r.Context(), store.StorageIntegration{
		Name:           in.Name,
		Provider:       in.Provider,
		Endpoint:       in.Endpoint,
		Region:         in.Region,
		Bucket:         in.Bucket,
		Prefix:         in.Prefix,
		AccessKey:      in.AccessKey,
		SealedSecret:   sealedSecret,
		ForcePathStyle: in.ForcePathStyle,
	})
	if err == nil {
		s.audit(r, "integration.storage.create", strconv.FormatInt(created.ID, 10), created.Name)
	}
	s.reply(w, r, http.StatusCreated, created, err)
}

func (s *server) updateStorageIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.StorageIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	var raw storageIntegrationInput
	if !s.readJSON(w, r, &raw) {
		return
	}
	in, fields := normalizeStorageInput(raw, len(cur.SealedSecret) == 0)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedSecret := cur.SealedSecret
	secretChanged := false
	if in.SecretKey != "" {
		sealedSecret, err = auth.Seal(s.dataDir, "storage:secret", []byte(in.SecretKey))
		if err != nil {
			internalError(w, r, err)
			return
		}
		secretChanged = true
	}

	configChanged := secretChanged ||
		cur.Endpoint != in.Endpoint ||
		cur.Region != in.Region ||
		cur.Bucket != in.Bucket ||
		cur.AccessKey != in.AccessKey ||
		cur.ForcePathStyle != in.ForcePathStyle

	cur.Name = in.Name
	cur.Provider = in.Provider
	cur.Endpoint = in.Endpoint
	cur.Region = in.Region
	cur.Bucket = in.Bucket
	cur.Prefix = in.Prefix
	cur.AccessKey = in.AccessKey
	cur.SealedSecret = sealedSecret
	cur.ForcePathStyle = in.ForcePathStyle
	if configChanged {
		cur.Validated = false
		cur.ValidatedAt = 0
	}

	if err := s.store.UpdateStorageIntegration(r.Context(), cur); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "integration.storage.update", strconv.FormatInt(id, 10), cur.Name)
	updated, err := s.store.StorageIntegration(r.Context(), id)
	s.reply(w, r, http.StatusOK, updated, err)
}

func (s *server) validateStorageIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.StorageIntegration(r.Context(), id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	secret, err := auth.Unseal(s.dataDir, "storage:secret", cur.SealedSecret)
	if err != nil {
		internalError(w, r, err)
		return
	}
	s3Cfg := backup.S3Config{
		Endpoint:       cur.Endpoint,
		Region:         cur.Region,
		Bucket:         cur.Bucket,
		Prefix:         cur.Prefix,
		AccessKey:      cur.AccessKey,
		SecretKey:      string(secret),
		ForcePathStyle: cur.ForcePathStyle,
	}
	testFn := s.backupHooks.S3Tester
	if testFn == nil {
		testFn = func(ctx context.Context, cfg backup.S3Config) error {
			return backup.TestS3(ctx, s.backupHooks.Client, cfg)
		}
	}
	if err := testFn(r.Context(), s3Cfg); err != nil {
		_ = s.store.SetStorageIntegrationValidated(r.Context(), id, false, 0)
		writeJSON(w, http.StatusBadGateway, errorBody{Error: problem.Internal})
		return
	}
	now := time.Now().Unix()
	if err := s.store.SetStorageIntegrationValidated(r.Context(), id, true, now); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "integration.storage.validate", strconv.FormatInt(id, 10), cur.Bucket)
	updated, err := s.store.StorageIntegration(r.Context(), id)
	s.reply(w, r, http.StatusOK, updated, err)
}

func (s *server) deleteStorageIntegrationHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteStorageIntegration(r.Context(), id)
	if err == nil {
		s.audit(r, "integration.storage.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}
