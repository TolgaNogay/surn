package deployer

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"

	"surn/internal/problem"
	"surn/internal/store"
)

const maxAppBackupBytes int64 = 5 << 30

func (d *Deployer) appMaintenance(appID int64) *sync.RWMutex {
	guard, _ := d.maintenance.LoadOrStore(appID, &sync.RWMutex{})
	return guard.(*sync.RWMutex)
}

func backupProblem(code string) error { return &failure{problem.Code(code), errors.New(code)} }

// AppBackupPath is computed from IDs, never a path supplied by a browser or archive.
func (d *Deployer) AppBackupPath(appID, id int64) string {
	return filepath.Join(d.dataDir, "app-backups", fmt.Sprint(appID), fmt.Sprintf("%d.tar.gz", id))
}

func (d *Deployer) backupVolume(ctx context.Context, appID, volumeID int64) (store.AppVolume, error) {
	a, err := d.store.App(ctx, appID)
	if err != nil {
		return store.AppVolume{}, err
	}
	if a.ServerID != 0 || a.SourceType == "compose" {
		return store.AppVolume{}, backupProblem("app_backup_unsupported")
	}
	deps, err := d.store.Deployments(ctx, appID)
	if err != nil {
		return store.AppVolume{}, err
	}
	running, err := d.engine.Containers(ctx)
	if err != nil {
		return store.AppVolume{}, &failure{problem.DockerUnavailable, err}
	}
	// Include old containers still draining, not only the current live deployment.
	for _, dep := range deps {
		if running[dep.ID] {
			return store.AppVolume{}, backupProblem("app_backup_stop_required")
		}
	}
	volumes, err := d.store.Volumes(ctx, appID)
	if err != nil {
		return store.AppVolume{}, err
	}
	for _, v := range volumes {
		if v.ID == volumeID {
			return v, nil
		}
	}
	return store.AppVolume{}, store.ErrNotFound
}

type archiveLimit struct {
	out       io.Writer
	remaining int64
}

func (w *archiveLimit) Write(p []byte) (int, error) {
	if int64(len(p)) > w.remaining {
		return 0, backupProblem("app_backup_too_large")
	}
	n, err := w.out.Write(p)
	w.remaining -= int64(n)
	return n, err
}

func (d *Deployer) saveVolumeBackup(ctx context.Context, v store.AppVolume) (store.AppBackup, error) {
	dir := filepath.Dir(d.AppBackupPath(v.AppID, 0))
	if err := os.MkdirAll(dir, 0700); err != nil {
		return store.AppBackup{}, err
	}
	f, err := os.CreateTemp(dir, ".pending-*")
	if err != nil {
		return store.AppBackup{}, err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	bounded := &archiveLimit{out: f, remaining: maxAppBackupBytes}
	if err := d.engine.BackupVolume(ctx, v.ID, bounded); err != nil {
		return store.AppBackup{}, err
	}
	if err := f.Sync(); err != nil {
		return store.AppBackup{}, err
	}
	info, err := f.Stat()
	if err != nil {
		return store.AppBackup{}, err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return store.AppBackup{}, err
	}
	if err := validateVolumeArchive(ctx, f); err != nil {
		return store.AppBackup{}, err
	}
	b, err := d.store.AddAppBackup(ctx, v, info.Size())
	if err != nil {
		return b, err
	}
	if err := os.Rename(f.Name(), d.AppBackupPath(v.AppID, b.ID)); err != nil {
		_ = d.store.DeleteAppBackup(context.WithoutCancel(ctx), v.AppID, b.ID)
		return store.AppBackup{}, err
	}
	return b, nil
}

func (d *Deployer) CreateAppBackup(ctx context.Context, appID, volumeID int64) (store.AppBackup, error) {
	guard := d.appMaintenance(appID)
	if !guard.TryLock() {
		return store.AppBackup{}, backupProblem("app_backup_busy")
	}
	defer guard.Unlock()
	v, err := d.backupVolume(ctx, appID, volumeID)
	if err != nil {
		return store.AppBackup{}, err
	}
	return d.saveVolumeBackup(ctx, v)
}

// Restore only archives created by this panel, onto the same still-mapped volume.
// A fresh safety backup is committed before the first write to the volume.
func (d *Deployer) RestoreAppBackup(ctx context.Context, appID, id int64) (store.AppBackup, error) {
	guard := d.appMaintenance(appID)
	if !guard.TryLock() {
		return store.AppBackup{}, backupProblem("app_backup_busy")
	}
	defer guard.Unlock()
	b, err := d.store.AppBackup(ctx, appID, id)
	if err != nil {
		return store.AppBackup{}, err
	}
	v, err := d.backupVolume(ctx, appID, b.VolumeID)
	if err != nil {
		return store.AppBackup{}, err
	}
	f, err := os.Open(d.AppBackupPath(appID, id))
	if err != nil {
		return store.AppBackup{}, err
	}
	defer f.Close()
	if err := validateVolumeArchive(ctx, f); err != nil {
		return store.AppBackup{}, err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return store.AppBackup{}, err
	}
	safety, err := d.saveVolumeBackup(ctx, v)
	if err != nil {
		return store.AppBackup{}, err
	}
	if err := d.engine.RestoreVolume(ctx, v.ID, f); err != nil {
		return safety, backupProblem("app_backup_restore_failed")
	}
	return safety, nil
}

// VerifyAppBackup restores an archive into a temporary volume without touching its production volume.
func (d *Deployer) VerifyAppBackup(ctx context.Context, appID, id int64) error {
	guard := d.appMaintenance(appID)
	if !guard.TryLock() {
		return backupProblem("app_backup_busy")
	}
	defer guard.Unlock()
	a, err := d.store.App(ctx, appID)
	if err != nil {
		return err
	}
	if a.ServerID != 0 || a.SourceType == "compose" {
		return backupProblem("app_backup_unsupported")
	}
	if _, err := d.store.AppBackup(ctx, appID, id); err != nil {
		return err
	}
	f, err := os.Open(d.AppBackupPath(appID, id))
	if err != nil {
		return err
	}
	defer f.Close()
	if err := validateVolumeArchive(ctx, f); err != nil {
		return err
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return err
	}
	return d.engine.VerifyVolumeRestore(ctx, 0, f)
}

func (d *Deployer) DeleteAppBackup(ctx context.Context, appID, id int64) error {
	guard := d.appMaintenance(appID)
	if !guard.TryLock() {
		return backupProblem("app_backup_busy")
	}
	defer guard.Unlock()
	if _, err := d.store.AppBackup(ctx, appID, id); err != nil {
		return err
	}
	if err := os.Remove(d.AppBackupPath(appID, id)); err != nil && !os.IsNotExist(err) {
		return err
	}
	return d.store.DeleteAppBackup(ctx, appID, id)
}

// Validate before any destructive restore; links must stay inside the volume.
func validateVolumeArchive(ctx context.Context, r io.Reader) error {
	gz, err := gzip.NewReader(r)
	if err != nil {
		return backupProblem("app_backup_invalid")
	}
	defer gz.Close()
	limited := &io.LimitedReader{R: gz, N: maxAppBackupBytes + 1}
	tr := tar.NewReader(limited)
	validPath := func(name string) bool {
		clean := path.Clean(name)
		return !path.IsAbs(name) && clean != ".." && !strings.HasPrefix(clean, "../") && !strings.ContainsRune(name, 0)
	}
	entries := 0
	types := map[string]byte{}
	hardLinks := map[string]string{}
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil || limited.N <= 0 {
			return backupProblem("app_backup_invalid")
		}
		entries++
		if entries > 100000 || h.Name == "" || !validPath(h.Name) || (path.Clean(h.Name) == "." && h.Typeflag != tar.TypeDir) {
			return backupProblem("app_backup_invalid")
		}
		name := path.Clean(h.Name)
		if _, duplicate := types[name]; duplicate {
			return backupProblem("app_backup_invalid")
		}
		types[name] = h.Typeflag
		switch h.Typeflag {
		case tar.TypeReg, tar.TypeRegA, tar.TypeDir:
		case tar.TypeSymlink:
			if h.Linkname == "" || path.IsAbs(h.Linkname) || !validPath(path.Join(path.Dir(h.Name), h.Linkname)) {
				return backupProblem("app_backup_invalid")
			}
		case tar.TypeLink:
			if h.Linkname == "" || !validPath(h.Linkname) {
				return backupProblem("app_backup_invalid")
			}
			hardLinks[name] = path.Clean(h.Linkname)
		default:
			return backupProblem("app_backup_invalid")
		}
	}
	// Never extract through an archive link, even one whose lexical target looks
	// safe. For example a -> '.', a/b -> '..' would otherwise create b -> '/'.
	for name := range types {
		for parent := path.Dir(name); parent != "."; parent = path.Dir(parent) {
			if kind, exists := types[parent]; exists && kind != tar.TypeDir {
				return backupProblem("app_backup_invalid")
			}
		}
	}
	for _, target := range hardLinks {
		kind, exists := types[target]
		if !exists || (kind != tar.TypeReg && kind != tar.TypeRegA) {
			return backupProblem("app_backup_invalid")
		}
	}
	// Consume the gzip footer as well, so truncated/corrupt archives cannot pass.
	if _, err := io.Copy(io.Discard, limited); err != nil || limited.N <= 0 || entries == 0 {
		return backupProblem("app_backup_invalid")
	}
	return nil
}

// BackupVolumeRaw streams a persistent volume archive directly from the container engine.
func (d *Deployer) BackupVolumeRaw(ctx context.Context, volumeID int64, out io.Writer) error {
	return d.engine.BackupVolume(ctx, volumeID, out)
}

// RestoreVolumeRaw restores a persistent volume archive directly through the container engine.
func (d *Deployer) RestoreVolumeRaw(ctx context.Context, volumeID int64, in io.Reader) error {
	return d.engine.RestoreVolume(ctx, volumeID, in)
}
