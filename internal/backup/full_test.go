package backup_test

import (
	"bytes"
	"context"
	"io"
	"os"
	"path/filepath"
	"testing"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/store"
)

func TestFullBackupInspectAndRestore(t *testing.T) {
	dataDir := t.TempDir()
	dbPath := filepath.Join(dataDir, "surn.db")
	st, err := store.Open(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	// Seed an admin, project, app, and seal key
	if err := st.CreateAdmin(t.Context(), store.Admin{Email: "admin@example.com", PasswordHash: "hash"}); err != nil {
		t.Fatal(err)
	}
	proj, err := st.CreateProject(t.Context(), "Alpha", "desc")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := auth.Seal(dataDir, "test", []byte("secret-payload")); err != nil {
		t.Fatal(err)
	}

	var volRestored []byte
	var mailRestored []byte
	hooks := backup.FullHooks{
		BackupMailVolume: func(_ context.Context, out io.Writer) error {
			_, err := out.Write([]byte("mail-tar-gz-bytes"))
			return err
		},
		RestoreMailVolume: func(_ context.Context, in io.Reader) error {
			b, err := io.ReadAll(in)
			mailRestored = b
			return err
		},
		BackupVolume: func(_ context.Context, id int64, out io.Writer) error {
			_, err := out.Write([]byte("vol-bytes"))
			return err
		},
		RestoreVolume: func(_ context.Context, id int64, in io.Reader) error {
			b, err := io.ReadAll(in)
			volRestored = b
			return err
		},
	}

	exec, err := backup.RunFull(t.Context(), st, dataDir, backup.FullBackupOptions{
		IncludeDB:      true,
		IncludeSecrets: true,
		IncludeMail:    true,
		IncludeVolumes: true,
		SurnVersion:    "1.2.3",
	}, hooks)
	if err != nil {
		t.Fatalf("RunFull: %v", err)
	}
	if exec.Status != "success" || !exec.LocalAvailable || exec.SizeBytes <= 0 {
		t.Fatalf("unexpected execution: %+v", exec)
	}

	arcPath, err := backup.SafeFullBackupPath(dataDir, exec.Archive)
	if err != nil {
		t.Fatal(err)
	}
	inspect, err := backup.InspectFullBackup(arcPath)
	if err != nil {
		t.Fatalf("InspectFullBackup: %v", err)
	}
	if !inspect.Valid || len(inspect.ChecksumErrors) != 0 {
		t.Fatalf("expected valid archive, got %+v", inspect)
	}
	if inspect.Manifest.Summary.Projects != 1 || inspect.Manifest.SurnVersion != "1.2.3" {
		t.Fatalf("unexpected manifest: %+v", inspect.Manifest)
	}

	// Mutate DB after backup: delete project and verify restore brings it back.
	if err := st.DeleteProject(t.Context(), proj.ID); err != nil {
		t.Fatal(err)
	}
	projects, err := st.Projects(t.Context())
	if err != nil || len(projects) != 0 {
		t.Fatalf("expected 0 projects before restore, got %d (%v)", len(projects), err)
	}

	// Overwrite secret.key to prove secrets restore restores original
	origKey, err := os.ReadFile(filepath.Join(dataDir, "secret.key"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dataDir, "secret.key"), bytes.Repeat([]byte{0x42}, 32), 0o600); err != nil {
		t.Fatal(err)
	}

	res, err := backup.RestoreFullBackup(t.Context(), st, dataDir, arcPath, backup.FullRestoreOptions{
		RestoreDB:      true,
		RestoreSecrets: true,
		RestoreMail:    true,
		RestoreVolumes: true,
	}, hooks)
	if err != nil {
		t.Fatalf("RestoreFullBackup: %v", err)
	}
	if res.SafetyBackup.Status != "success" {
		t.Fatalf("expected safety backup success, got %+v", res.SafetyBackup)
	}

	projectsAfter, err := st.Projects(t.Context())
	if err != nil || len(projectsAfter) != 1 || projectsAfter[0].Name != "Alpha" {
		t.Fatalf("expected Alpha project restored, got %+v (%v)", projectsAfter, err)
	}
	gotKey, err := os.ReadFile(filepath.Join(dataDir, "secret.key"))
	if err != nil || !bytes.Equal(gotKey, origKey) {
		t.Fatalf("expected original secret.key restored")
	}
	if string(mailRestored) != "mail-tar-gz-bytes" {
		t.Fatalf("expected mail volume restored, got %q", string(mailRestored))
	}
	_ = volRestored
}
