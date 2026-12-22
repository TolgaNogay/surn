//go:build e2e

package docker

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"testing"
	"time"

	"surn/internal/command"
)

func TestVolumeBackupRoundTrip(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Minute)
	defer cancel()
	d := New(fmt.Sprintf("backup-test-%d", time.Now().UnixNano()))
	if err := d.Ready(ctx); err != nil {
		t.Fatal(err)
	}
	if err := d.ensureVolume(ctx, d.volume(1), 1); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if err := d.RemoveVolume(cleanup, 1); err != nil {
			t.Error(err)
		}
	})
	run := func(script string) string {
		t.Helper()
		out, err := command.Run(ctx, nil, dockerEnv(), "docker", "run", "--rm", "--network", "none", "--mount", "type=volume,src="+d.volume(1)+",dst=/data", "busybox:1.37", "sh", "-eu", "-c", script)
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	run("mkdir /data/nested; printf original > /data/nested/file; printf hidden > /data/.hidden; ln -s nested/file /data/link; chmod 640 /data/nested/file; chown 1234:1234 /data/nested/file")
	var archive bytes.Buffer
	if err := d.BackupVolume(ctx, 1, &archive); err != nil {
		t.Fatal(err)
	}
	run("printf changed > /data/nested/file; touch /data/stale")
	if err := d.RestoreVolume(ctx, 1, bytes.NewReader(archive.Bytes())); err != nil {
		t.Fatal(err)
	}
	got := run("cat /data/nested/file /data/.hidden /data/link; test ! -e /data/stale; stat -c '%a %u %g' /data/nested/file")
	if got != "originalhiddenoriginal640 1234 1234" {
		t.Fatalf("restored data/metadata: %q", got)
	}
	// Missing volumes must never be silently recreated as empty backups.
	if err := d.BackupVolume(ctx, 999, io.Discard); err == nil {
		t.Fatal("backed up a nonexistent volume")
	}
}
