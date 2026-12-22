package deployer_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"surn/internal/deployer"
)

func TestAppBackupRestoreSafetyAndFailures(t *testing.T) {
	b := newBench(t)
	appID := b.app("backup", "example.com")
	b.d = deployer.New(b.st, b.fake, b.fake, b.dir, b.timing)
	vol, err := b.st.AddVolume(t.Context(), appID, "data", "/data")
	if err != nil {
		t.Fatal(err)
	}
	original, err := b.d.CreateAppBackup(t.Context(), appID, vol.ID)
	if err != nil {
		t.Fatal(err)
	}
	b.fake.SetHook(func(_ context.Context, call string) error {
		if strings.HasPrefix(call, "backup-volume") {
			return errors.New("disk full")
		}
		return nil
	})
	if _, err := b.d.RestoreAppBackup(t.Context(), appID, original.ID); err == nil {
		t.Fatal("restore succeeded without safety backup")
	}
	for _, call := range b.fake.Calls() {
		if strings.HasPrefix(call, "restore-volume") {
			t.Fatal("modified data without a safety backup")
		}
	}
	b.fake.SetHook(func(_ context.Context, call string) error {
		if strings.HasPrefix(call, "restore-volume") {
			return errors.New("restore failed")
		}
		return nil
	})
	safety, err := b.d.RestoreAppBackup(t.Context(), appID, original.ID)
	if err == nil || safety.ID == 0 {
		t.Fatalf("safety backup missing on failed restore: %+v %v", safety, err)
	}
	if _, err := os.Stat(b.d.AppBackupPath(appID, safety.ID)); err != nil {
		t.Fatal(err)
	}
	backups, err := b.st.AppBackups(t.Context(), appID)
	if err != nil || len(backups) != 2 {
		t.Fatalf("failed operations leaked metadata: %+v %v", backups, err)
	}
	b.fake.SetHook(nil)
	if err := os.WriteFile(b.d.AppBackupPath(appID, original.ID), []byte("broken archive"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := b.d.RestoreAppBackup(t.Context(), appID, original.ID); err == nil {
		t.Fatal("corrupt archive restored")
	}
	backups, _ = b.st.AppBackups(t.Context(), appID)
	if len(backups) != 2 {
		t.Fatal("invalid archive should fail before making safety backup")
	}
	entries, err := os.ReadDir(fmt.Sprintf("%s/app-backups/%d", b.dir, appID))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".pending") {
			t.Fatal("temporary archive left behind")
		}
	}
	// Once the original volume is removed, download survives but restore cannot touch a new volume.
	if err := b.st.DeleteVolume(t.Context(), appID, vol.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := b.d.RestoreAppBackup(t.Context(), appID, safety.ID); err == nil {
		t.Fatal("restored to deleted volume")
	}
}

func TestAppBackupExcludesConcurrentMutation(t *testing.T) {
	b := newBench(t)
	appID := b.app("backup", "example.com")
	b.d = deployer.New(b.st, b.fake, b.fake, b.dir, b.timing)
	vol, err := b.st.AddVolume(t.Context(), appID, "data", "/data")
	if err != nil {
		t.Fatal(err)
	}
	entered, release := make(chan struct{}), make(chan struct{})
	b.fake.SetHook(func(ctx context.Context, call string) error {
		if strings.HasPrefix(call, "backup-volume") {
			close(entered)
			select {
			case <-release:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return nil
	})
	result := make(chan error, 1)
	go func() { _, err := b.d.CreateAppBackup(t.Context(), appID, vol.ID); result <- err }()
	select {
	case <-entered:
	case <-time.After(time.Second):
		t.Fatal("backup did not start")
	}
	_, busy := b.d.CreateAppBackup(t.Context(), appID, vol.ID)
	code, known := deployer.ProblemOf(busy)
	if !known || code != "app_backup_busy" {
		t.Fatalf("concurrent backup: %v", busy)
	}
	deleted := make(chan error, 1)
	go func() { deleted <- b.d.DeleteVolume(t.Context(), appID, vol.ID) }()
	select {
	case err := <-deleted:
		t.Fatalf("volume deleted during backup: %v", err)
	case <-time.After(20 * time.Millisecond):
	}
	close(release)
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	if err := <-deleted; err != nil {
		t.Fatal(err)
	}
}
