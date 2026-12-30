package server

import (
	"context"
	"strconv"
	"testing"
	"time"

	"surn/internal/auth"
	"surn/internal/backup"
	"surn/internal/store"
)

func TestDeleteFullBackupRemovesS3Object(t *testing.T) {
	c := newClient(t)
	c.register()
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	c.serve(s)
	ctx := context.Background()

	cfg, err := c.st.BackupSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	cfg.S3Enabled = true
	cfg.S3Validated = true
	cfg.S3Endpoint = "https://s3.example.com"
	cfg.S3Bucket = "bucket"
	cfg.S3Prefix = "prefix"
	cfg.S3AccessKey = "access"
	cfg.SealedS3Secret, err = auth.Seal(c.dir, "backup:s3", []byte("secret"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.st.SaveBackupSettings(ctx, cfg, time.Now()); err != nil {
		t.Fatal(err)
	}

	id, err := c.st.CreateFullBackupExecution(ctx, store.FullBackupExecution{
		Status: "success", Archive: "full.tar.gz", StartedAt: time.Now().Unix(), IncludeDB: true,
	})
	if err != nil {
		t.Fatal(err)
	}
	const s3Key = "prefix/full/full.tar.gz"
	if err := c.st.FinishFullBackupExecution(ctx, id, "success", 42, 1, false, true, s3Key, "{}", "", time.Now()); err != nil {
		t.Fatal(err)
	}

	var deletedKey string
	s.fullBackupHooks.S3Deleter = func(_ context.Context, got backup.S3Config, key string) error {
		if got.Endpoint != cfg.S3Endpoint || got.Bucket != cfg.S3Bucket || got.AccessKey != cfg.S3AccessKey {
			t.Fatalf("unexpected S3 config: %+v", got)
		}
		deletedKey = key
		return nil
	}

	c.wantStatus(c.do("DELETE", "/api/settings/backup/full/"+strconv.FormatInt(id, 10), "", nil), 204)
	if deletedKey != s3Key {
		t.Fatalf("S3 delete key = %q, want %q", deletedKey, s3Key)
	}
}
