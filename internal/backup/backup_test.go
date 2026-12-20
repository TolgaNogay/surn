package backup

import (
	"context"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"surn/internal/store"
)

func TestCronValidationAndMatch(t *testing.T) {
	if !ValidCron("0 0 * * *") || !ValidCron("*/15 1-6 * * 1-5") || !ValidCron("@daily") {
		t.Fatal("expected valid cron expressions to pass")
	}
	if ValidCron("* *") || ValidCron("60 * * * *") || ValidCron("0 0 * 13 *") {
		t.Fatal("expected invalid cron expressions to fail")
	}
	ts := time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC) // Monday
	ok, err := CronMatches("0 0 * * 1", ts)
	if err != nil || !ok {
		t.Fatalf("expected cron match, got ok=%v err=%v", ok, err)
	}
	ok, err = CronMatches("30 0 * * 1", ts)
	if err != nil || ok {
		t.Fatalf("expected cron non-match, got ok=%v err=%v", ok, err)
	}
}

func TestRunOnceAndRetention(t *testing.T) {
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	ctx := context.Background()
	cfg, err := st.BackupSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg.LocalBackupsToKeep = 1
	if _, err := st.SaveBackupSettings(ctx, cfg, time.Now()); err != nil {
		t.Fatal(err)
	}

	first, err := RunOnce(ctx, st, dir, Hooks{})
	if err != nil {
		t.Fatal(err)
	}
	if first.Status != "success" || !first.LocalAvailable || first.SizeBytes == 0 {
		t.Fatalf("unexpected first backup: %+v", first)
	}

	time.Sleep(1100 * time.Millisecond)
	second, err := RunOnce(ctx, st, dir, Hooks{})
	if err != nil {
		t.Fatal(err)
	}
	if second.Status != "success" || !second.LocalAvailable {
		t.Fatalf("unexpected second backup: %+v", second)
	}

	reloadedFirst, err := st.BackupExecution(ctx, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if reloadedFirst.Status != "deleted" || reloadedFirst.LocalAvailable {
		t.Fatalf("expected retention to prune first backup: %+v", reloadedFirst)
	}
	if _, err := os.Stat(filepath.Join(dir, "backups", first.Archive)); !os.IsNotExist(err) {
		t.Fatalf("expected pruned file removed from disk, got err=%v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "backups", second.Archive)); err != nil {
		t.Fatalf("expected latest backup file to exist on disk: %v", err)
	}
}

func TestBuildS3RequestSigning(t *testing.T) {
	req, err := buildS3Request(context.Background(), http.MethodHead, S3Config{
		Endpoint:       "https://s3.example.com",
		Region:         "eu-central-1",
		Bucket:         "surn-backups",
		AccessKey:      "AKIA123",
		SecretKey:      "secret123",
		ForcePathStyle: true,
	}, "", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	if req.URL.String() != "https://s3.example.com/surn-backups" {
		t.Fatalf("unexpected s3 url: %s", req.URL.String())
	}
	if got := req.Header.Get("Authorization"); got == "" {
		t.Fatal("missing Authorization header")
	}
}
