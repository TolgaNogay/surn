package backup

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"surn/internal/auth"
	"surn/internal/store"
)

var fullRunMu sync.Mutex

const maxFullEntryBytes int64 = 10 << 30 // 10 GiB per archive entry safety guard

// FullBackupOptions selects which subsystems are included in a full-site backup.
type FullBackupOptions struct {
	IncludeDB      bool   `json:"includeDb"`
	IncludeSecrets bool   `json:"includeSecrets"`
	IncludeMail    bool   `json:"includeMail"`
	IncludeVolumes bool   `json:"includeVolumes"`
	UploadToS3     bool   `json:"uploadToS3"`
	SurnVersion    string `json:"surnVersion,omitempty"`
}

// FullRestoreOptions selects which subsystems to restore from a full-site archive.
type FullRestoreOptions struct {
	RestoreDB      bool `json:"restoreDb"`
	RestoreSecrets bool `json:"restoreSecrets"`
	RestoreMail    bool `json:"restoreMail"`
	RestoreVolumes bool `json:"restoreVolumes"`
}

// FullHooks injects Docker volume & S3 operations for production and tests.
type FullHooks struct {
	Client            *http.Client
	S3Uploader        func(context.Context, S3Config, string, string) error
	S3Deleter         func(context.Context, S3Config, string) error
	BackupVolume      func(context.Context, int64, io.Writer) error
	RestoreVolume     func(context.Context, int64, io.Reader) error
	BackupMailVolume  func(context.Context, io.Writer) error
	RestoreMailVolume func(context.Context, io.Reader) error
}

// FullManifestScopes records which scopes were selected when creating the archive.
type FullManifestScopes struct {
	Database bool `json:"database"`
	Secrets  bool `json:"secrets"`
	Mail     bool `json:"mail"`
	Volumes  bool `json:"volumes"`
}

// FullManifestEntry describes a single archived payload and its SHA-256 digest.
type FullManifestEntry struct {
	Path      string `json:"path"`
	Kind      string `json:"kind"` // "db", "secret", "mail", "volume"
	Label     string `json:"label"`
	SizeBytes int64  `json:"sizeBytes"`
	SHA256    string `json:"sha256"`
	VolumeID  int64  `json:"volumeId,omitempty"`
	AppID     int64  `json:"appId,omitempty"`
	MountPath string `json:"mountPath,omitempty"`
}

// FullManifest is embedded as manifest.json inside every full-site backup archive.
type FullManifest struct {
	Version      string                  `json:"version"`
	CreatedAt    int64                   `json:"createdAt"`
	InstanceUUID string                  `json:"instanceUuid"`
	SurnVersion  string                  `json:"surnVersion,omitempty"`
	Scopes       FullManifestScopes      `json:"scopes"`
	Summary      store.FullBackupSummary `json:"summary"`
	Entries      []FullManifestEntry     `json:"entries"`
}

// FullInspectResult reports manifest metadata and SHA-256 integrity checks for an archive.
type FullInspectResult struct {
	Valid          bool         `json:"valid"`
	ArchiveSize    int64        `json:"archiveSize"`
	ChecksumErrors []string     `json:"checksumErrors"`
	Manifest       FullManifest `json:"manifest"`
}

// FullRestoreResult returns the pre-restore safety backup and restored scopes.
type FullRestoreResult struct {
	SafetyBackup    store.FullBackupExecution `json:"safetyBackup"`
	RestoredEntries int                       `json:"restoredEntries"`
	Manifest        FullManifest              `json:"manifest"`
}

// SafeFullBackupPath resolves an archive filename inside <dataDir>/full-backups and rejects traversal.
func SafeFullBackupPath(dataDir, archive string) (string, error) {
	base := filepath.Base(archive)
	if archive == "" || base != archive || base == "." || base == ".." {
		return "", errors.New("invalid full backup path")
	}
	root := filepath.Clean(filepath.Join(dataDir, "full-backups"))
	full := filepath.Join(root, base)
	if !strings.HasPrefix(full, root+string(filepath.Separator)) {
		return "", errors.New("invalid full backup path")
	}
	return full, nil
}

// RunFull creates a full-site .tar.gz archive with manifest.json and optional S3 upload.
func RunFull(ctx context.Context, st *store.Store, dataDir string, opts FullBackupOptions, hooks FullHooks) (store.FullBackupExecution, error) {
	fullRunMu.Lock()
	defer fullRunMu.Unlock()

	if !opts.IncludeDB && !opts.IncludeSecrets && !opts.IncludeMail && !opts.IncludeVolumes {
		return store.FullBackupExecution{}, errors.New("at least one backup scope must be selected")
	}

	cfg, err := st.BackupSettings(ctx)
	if err != nil {
		return store.FullBackupExecution{}, err
	}
	summary, err := st.FullBackupSummaryCounts(ctx)
	if err != nil {
		return store.FullBackupExecution{}, err
	}

	dir := filepath.Join(dataDir, "full-backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return store.FullBackupExecution{}, err
	}

	started := time.Now().UTC()
	archive := fmt.Sprintf("surn-full-%s-%s.tar.gz", started.Format("20060102-150405"), randomHex(4))
	destPath := filepath.Join(dir, archive)

	execID, err := st.CreateFullBackupExecution(ctx, store.FullBackupExecution{
		Status:         "running",
		Archive:        archive,
		LocalPath:      archive,
		IncludeDB:      opts.IncludeDB,
		IncludeSecrets: opts.IncludeSecrets,
		IncludeMail:    opts.IncludeMail,
		IncludeVolumes: opts.IncludeVolumes,
		StartedAt:      started.Unix(),
	})
	if err != nil {
		return store.FullBackupExecution{}, err
	}

	timeout := time.Duration(cfg.TimeoutSec) * time.Second
	if timeout <= 0 {
		timeout = time.Hour
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	manifest := FullManifest{
		Version:      "1",
		CreatedAt:    started.Unix(),
		InstanceUUID: cfg.InstanceUUID,
		SurnVersion:  opts.SurnVersion,
		Scopes: FullManifestScopes{
			Database: opts.IncludeDB,
			Secrets:  opts.IncludeSecrets,
			Mail:     opts.IncludeMail,
			Volumes:  opts.IncludeVolumes,
		},
		Summary: summary,
		Entries: make([]FullManifestEntry, 0),
	}

	var sizeBytes int64
	var localAvail, s3Avail bool
	var s3Key, errMsg string
	status := "success"

	buildErr := buildFullArchive(runCtx, st, dataDir, destPath, opts, hooks, &manifest)
	if buildErr != nil {
		status = "failed"
		errMsg = buildErr.Error()
		_ = os.Remove(destPath)
	} else if info, statErr := os.Stat(destPath); statErr == nil {
		sizeBytes = info.Size()
		localAvail = true
	} else {
		status = "failed"
		errMsg = statErr.Error()
		_ = os.Remove(destPath)
	}

	if status == "success" && opts.UploadToS3 {
		if !cfg.S3Enabled || !cfg.S3Validated || len(cfg.SealedS3Secret) == 0 {
			status = "failed"
			errMsg = "S3 backup target is not configured and validated"
		} else {
			secret, unsealErr := auth.Unseal(dataDir, "backup:s3", cfg.SealedS3Secret)
			if unsealErr != nil {
				status = "failed"
				errMsg = unsealErr.Error()
			} else {
				s3Cfg := S3Config{
					Endpoint:       cfg.S3Endpoint,
					Region:         cfg.S3Region,
					Bucket:         cfg.S3Bucket,
					Prefix:         cfg.S3Prefix,
					AccessKey:      cfg.S3AccessKey,
					SecretKey:      string(secret),
					ForcePathStyle: cfg.S3ForcePathStyle,
				}
				key := path.Join("full", archive)
				if trimmed := strings.Trim(cfg.S3Prefix, "/"); trimmed != "" {
					key = path.Join(trimmed, "full", archive)
				}
				upFn := hooks.S3Uploader
				if upFn == nil {
					upFn = func(c context.Context, s3c S3Config, k, fp string) error {
						return UploadS3(c, hooks.Client, s3c, k, fp)
					}
				}
				if upErr := upFn(runCtx, s3Cfg, key, destPath); upErr != nil {
					status = "failed"
					errMsg = upErr.Error()
				} else {
					s3Avail = true
					s3Key = key
				}
			}
		}
	}

	manifestRaw, _ := json.Marshal(manifest)
	finished := time.Now().UTC()
	durMs := finished.Sub(started).Milliseconds()
	if durMs < 1 {
		durMs = 1
	}
	if err := st.FinishFullBackupExecution(ctx, execID, status, sizeBytes, durMs, localAvail, s3Avail, s3Key, string(manifestRaw), errMsg, finished); err != nil {
		return store.FullBackupExecution{}, err
	}
	return st.FullBackupExecution(ctx, execID)
}

func buildFullArchive(ctx context.Context, st *store.Store, dataDir, destPath string, opts FullBackupOptions, hooks FullHooks, manifest *FullManifest) error {
	stageDir, err := os.MkdirTemp("", "surn-full-stage-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stageDir)

	outFile, err := os.OpenFile(destPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer func() {
		if outFile != nil {
			outFile.Close()
		}
	}()

	gz := gzip.NewWriter(outFile)
	tw := tar.NewWriter(gz)

	addStagedFile := func(archivePath, kind, label, filePath string, volID, appID int64, mountPath string) error {
		info, err := os.Stat(filePath)
		if err != nil {
			return err
		}
		f, err := os.Open(filePath)
		if err != nil {
			return err
		}
		defer f.Close()

		h := sha256.New()
		hdr := &tar.Header{
			Name:    archivePath,
			Mode:    0o600,
			Size:    info.Size(),
			ModTime: time.Unix(manifest.CreatedAt, 0).UTC(),
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		if _, err := io.Copy(io.MultiWriter(tw, h), f); err != nil {
			return err
		}
		manifest.Entries = append(manifest.Entries, FullManifestEntry{
			Path:      archivePath,
			Kind:      kind,
			Label:     label,
			SizeBytes: info.Size(),
			SHA256:    hex.EncodeToString(h.Sum(nil)),
			VolumeID:  volID,
			AppID:     appID,
			MountPath: mountPath,
		})
		return nil
	}

	if opts.IncludeDB {
		dbStage := filepath.Join(stageDir, "surn.db")
		if err := st.VacuumInto(ctx, dbStage); err != nil {
			return fmt.Errorf("database snapshot: %w", err)
		}
		if err := addStagedFile("database/surn.db", "db", "Panel SQLite Database", dbStage, 0, 0, ""); err != nil {
			return err
		}
	}

	if opts.IncludeSecrets {
		keyPath := filepath.Join(dataDir, "secret.key")
		if _, err := os.Stat(keyPath); err == nil {
			if err := addStagedFile("secrets/secret.key", "secret", "Master Sealing Key", keyPath, 0, 0, ""); err != nil {
				return err
			}
		}
	}

	if opts.IncludeMail && hooks.BackupMailVolume != nil {
		mailStage := filepath.Join(stageDir, "mail-data.tar.gz")
		mf, err := os.OpenFile(mailStage, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		mErr := hooks.BackupMailVolume(ctx, mf)
		_ = mf.Close()
		if mErr == nil {
			if err := addStagedFile("mail/mail-data.tar.gz", "mail", "Mail Server Data Volume", mailStage, 0, 0, ""); err != nil {
				return err
			}
		}
	}

	if opts.IncludeVolumes && hooks.BackupVolume != nil {
		vols, err := st.AllAppVolumes(ctx)
		if err != nil {
			return err
		}
		for _, v := range vols {
			volStage := filepath.Join(stageDir, fmt.Sprintf("vol-%d.tar.gz", v.ID))
			vf, err := os.OpenFile(volStage, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
			if err != nil {
				return err
			}
			vErr := hooks.BackupVolume(ctx, v.ID, vf)
			_ = vf.Close()
			if vErr != nil {
				return fmt.Errorf("volume %d (%s): %w", v.ID, v.MountPath, vErr)
			}
			arcPath := fmt.Sprintf("volumes/vol-%d.tar.gz", v.ID)
			label := fmt.Sprintf("App #%d Volume (%s)", v.AppID, v.MountPath)
			if err := addStagedFile(arcPath, "volume", label, volStage, v.ID, v.AppID, v.MountPath); err != nil {
				return err
			}
		}
	}

	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	if err := tw.WriteHeader(&tar.Header{
		Name:    "manifest.json",
		Mode:    0o600,
		Size:    int64(len(manifestBytes)),
		ModTime: time.Unix(manifest.CreatedAt, 0).UTC(),
	}); err != nil {
		return err
	}
	if _, err := tw.Write(manifestBytes); err != nil {
		return err
	}

	if err := tw.Close(); err != nil {
		return err
	}
	if err := gz.Close(); err != nil {
		return err
	}
	if err := outFile.Sync(); err != nil {
		return err
	}
	err = outFile.Close()
	outFile = nil
	return err
}

func safeArchiveMemberName(name string) (string, error) {
	cleaned := path.Clean(strings.TrimPrefix(name, "./"))
	if cleaned == "." || cleaned == "" || strings.HasPrefix(cleaned, "/") || strings.HasPrefix(cleaned, "..") || strings.Contains(cleaned, "\\") {
		return "", fmt.Errorf("unsafe archive path %q", name)
	}
	return cleaned, nil
}

// InspectFullBackup validates archive structure, parses manifest.json, and checks SHA-256 digests.
func InspectFullBackup(archivePath string) (FullInspectResult, error) {
	info, err := os.Stat(archivePath)
	if err != nil {
		return FullInspectResult{}, err
	}
	f, err := os.Open(archivePath)
	if err != nil {
		return FullInspectResult{}, err
	}
	defer f.Close()

	gz, err := gzip.NewReader(f)
	if err != nil {
		return FullInspectResult{}, fmt.Errorf("invalid gzip archive: %w", err)
	}
	defer gz.Close()

	tr := tar.NewReader(gz)
	actualDigests := make(map[string]string)
	actualSizes := make(map[string]int64)
	var manifestRaw []byte

	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return FullInspectResult{}, fmt.Errorf("corrupt tar stream: %w", err)
		}
		if hdr.Typeflag == tar.TypeDir {
			continue
		}
		if hdr.Typeflag != tar.TypeReg && hdr.Typeflag != tar.TypeRegA {
			return FullInspectResult{}, fmt.Errorf("unsupported tar entry type %d for %q", hdr.Typeflag, hdr.Name)
		}
		if hdr.Size < 0 || hdr.Size > maxFullEntryBytes {
			return FullInspectResult{}, fmt.Errorf("entry %q exceeds size limit", hdr.Name)
		}
		name, err := safeArchiveMemberName(hdr.Name)
		if err != nil {
			return FullInspectResult{}, err
		}
		limited := io.LimitReader(tr, hdr.Size+1)
		if name == "manifest.json" {
			buf, err := io.ReadAll(limited)
			if err != nil {
				return FullInspectResult{}, err
			}
			if int64(len(buf)) != hdr.Size {
				return FullInspectResult{}, errors.New("manifest.json size mismatch")
			}
			manifestRaw = buf
			continue
		}
		h := sha256.New()
		n, err := io.Copy(h, limited)
		if err != nil {
			return FullInspectResult{}, err
		}
		if n != hdr.Size {
			return FullInspectResult{}, fmt.Errorf("entry %q size mismatch", name)
		}
		actualSizes[name] = n
		actualDigests[name] = hex.EncodeToString(h.Sum(nil))
	}

	if len(manifestRaw) == 0 {
		return FullInspectResult{}, errors.New("archive does not contain manifest.json")
	}
	var manifest FullManifest
	if err := json.Unmarshal(manifestRaw, &manifest); err != nil {
		return FullInspectResult{}, fmt.Errorf("invalid manifest.json: %w", err)
	}

	var checksumErrors []string
	for _, entry := range manifest.Entries {
		gotDigest, ok := actualDigests[entry.Path]
		if !ok {
			checksumErrors = append(checksumErrors, fmt.Sprintf("missing entry: %s", entry.Path))
			continue
		}
		if actualSizes[entry.Path] != entry.SizeBytes {
			checksumErrors = append(checksumErrors, fmt.Sprintf("size mismatch for %s", entry.Path))
		}
		if gotDigest != entry.SHA256 {
			checksumErrors = append(checksumErrors, fmt.Sprintf("sha256 mismatch for %s", entry.Path))
		}
	}

	return FullInspectResult{
		Valid:          len(checksumErrors) == 0,
		ArchiveSize:    info.Size(),
		ChecksumErrors: checksumErrors,
		Manifest:       manifest,
	}, nil
}

// RestoreFullBackup verifies the archive, creates a pre-restore safety snapshot, and restores selected scopes.
func RestoreFullBackup(ctx context.Context, st *store.Store, dataDir, archivePath string, opts FullRestoreOptions, hooks FullHooks) (FullRestoreResult, error) {
	fullRunMu.Lock()
	defer fullRunMu.Unlock()

	inspect, err := InspectFullBackup(archivePath)
	if err != nil {
		return FullRestoreResult{}, err
	}
	if !inspect.Valid {
		return FullRestoreResult{}, fmt.Errorf("archive integrity check failed: %s", strings.Join(inspect.ChecksumErrors, "; "))
	}

	// Create a pre-restore safety snapshot (DB + secrets) before mutating state.
	// Release fullRunMu temporarily around RunFull or call internal helper; simplest is to create safety archive directly here.
	safety, err := createSafetySnapshotLocked(ctx, st, dataDir)
	if err != nil {
		return FullRestoreResult{}, fmt.Errorf("pre-restore safety backup failed: %w", err)
	}

	stageDir, err := os.MkdirTemp("", "surn-full-restore-*")
	if err != nil {
		return FullRestoreResult{}, err
	}
	defer os.RemoveAll(stageDir)

	if err := extractFullArchive(archivePath, stageDir); err != nil {
		return FullRestoreResult{}, err
	}

	restoredCount := 0

	if opts.RestoreSecrets {
		secSrc := filepath.Join(stageDir, "secrets", "secret.key")
		if raw, err := os.ReadFile(secSrc); err == nil {
			if len(raw) != 32 {
				return FullRestoreResult{}, fmt.Errorf("invalid secret.key length %d", len(raw))
			}
			tmpKey := filepath.Join(dataDir, ".secret.key.tmp")
			if err := os.WriteFile(tmpKey, raw, 0o600); err != nil {
				return FullRestoreResult{}, err
			}
			if err := os.Rename(tmpKey, filepath.Join(dataDir, "secret.key")); err != nil {
				_ = os.Remove(tmpKey)
				return FullRestoreResult{}, err
			}
			restoredCount++
		}
	}

	if opts.RestoreDB {
		dbSrc := filepath.Join(stageDir, "database", "surn.db")
		if _, err := os.Stat(dbSrc); err == nil {
			if err := st.RestoreFrom(ctx, dbSrc); err != nil {
				return FullRestoreResult{}, fmt.Errorf("restore database: %w", err)
			}
			restoredCount++
		}
	}

	if opts.RestoreMail && hooks.RestoreMailVolume != nil {
		mailSrc := filepath.Join(stageDir, "mail", "mail-data.tar.gz")
		if f, err := os.Open(mailSrc); err == nil {
			rErr := hooks.RestoreMailVolume(ctx, f)
			_ = f.Close()
			if rErr != nil {
				return FullRestoreResult{}, fmt.Errorf("restore mail volume: %w", rErr)
			}
			restoredCount++
		}
	}

	if opts.RestoreVolumes && hooks.RestoreVolume != nil {
		for _, entry := range inspect.Manifest.Entries {
			if entry.Kind != "volume" || entry.VolumeID <= 0 {
				continue
			}
			volSrc := filepath.Join(stageDir, filepath.FromSlash(entry.Path))
			f, err := os.Open(volSrc)
			if err != nil {
				return FullRestoreResult{}, fmt.Errorf("open volume archive %s: %w", entry.Path, err)
			}
			rErr := hooks.RestoreVolume(ctx, entry.VolumeID, f)
			_ = f.Close()
			if rErr != nil {
				return FullRestoreResult{}, fmt.Errorf("restore volume %d: %w", entry.VolumeID, rErr)
			}
			restoredCount++
		}
	}

	return FullRestoreResult{
		SafetyBackup:    safety,
		RestoredEntries: restoredCount,
		Manifest:        inspect.Manifest,
	}, nil
}

func createSafetySnapshotLocked(ctx context.Context, st *store.Store, dataDir string) (store.FullBackupExecution, error) {
	cfg, err := st.BackupSettings(ctx)
	if err != nil {
		return store.FullBackupExecution{}, err
	}
	summary, err := st.FullBackupSummaryCounts(ctx)
	if err != nil {
		return store.FullBackupExecution{}, err
	}
	dir := filepath.Join(dataDir, "full-backups")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return store.FullBackupExecution{}, err
	}
	started := time.Now().UTC()
	archive := fmt.Sprintf("surn-safety-%s-%s.tar.gz", started.Format("20060102-150405"), randomHex(4))
	destPath := filepath.Join(dir, archive)

	execID, err := st.CreateFullBackupExecution(ctx, store.FullBackupExecution{
		Status:         "running",
		Archive:        archive,
		LocalPath:      archive,
		IncludeDB:      true,
		IncludeSecrets: true,
		StartedAt:      started.Unix(),
	})
	if err != nil {
		return store.FullBackupExecution{}, err
	}
	manifest := FullManifest{
		Version:      "1",
		CreatedAt:    started.Unix(),
		InstanceUUID: cfg.InstanceUUID,
		Scopes:       FullManifestScopes{Database: true, Secrets: true},
		Summary:      summary,
		Entries:      make([]FullManifestEntry, 0),
	}
	opts := FullBackupOptions{IncludeDB: true, IncludeSecrets: true}
	var sizeBytes int64
	var localAvail bool
	var errMsg string
	status := "success"
	if err := buildFullArchive(ctx, st, dataDir, destPath, opts, FullHooks{}, &manifest); err != nil {
		status = "failed"
		errMsg = err.Error()
		_ = os.Remove(destPath)
	} else if info, statErr := os.Stat(destPath); statErr == nil {
		sizeBytes = info.Size()
		localAvail = true
	}
	manifestRaw, _ := json.Marshal(manifest)
	finished := time.Now().UTC()
	durMs := max(int64(1), finished.Sub(started).Milliseconds())
	if err := st.FinishFullBackupExecution(ctx, execID, status, sizeBytes, durMs, localAvail, false, "", string(manifestRaw), errMsg, finished); err != nil {
		return store.FullBackupExecution{}, err
	}
	return st.FullBackupExecution(ctx, execID)
}

func extractFullArchive(archivePath, stageDir string) error {
	f, err := os.Open(archivePath)
	if err != nil {
		return err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return err
		}
		if hdr.Typeflag == tar.TypeDir {
			continue
		}
		name, err := safeArchiveMemberName(hdr.Name)
		if err != nil {
			return err
		}
		dest := filepath.Join(stageDir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(dest), 0o700); err != nil {
			return err
		}
		out, err := os.OpenFile(dest, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
		if err != nil {
			return err
		}
		_, copyErr := io.Copy(out, io.LimitReader(tr, hdr.Size))
		closeErr := out.Close()
		if copyErr != nil {
			return copyErr
		}
		if closeErr != nil {
			return closeErr
		}
	}
	return nil
}

// ParseVolumeIDFromArchivePath extracts volumeId from "volumes/vol-123.tar.gz".
func ParseVolumeIDFromArchivePath(p string) (int64, bool) {
	if !strings.HasPrefix(p, "volumes/vol-") || !strings.HasSuffix(p, ".tar.gz") {
		return 0, false
	}
	raw := strings.TrimSuffix(strings.TrimPrefix(p, "volumes/vol-"), ".tar.gz")
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || id <= 0 {
		return 0, false
	}
	return id, true
}

// Unused helper guard if bytes imported
var _ = bytes.NewReader
