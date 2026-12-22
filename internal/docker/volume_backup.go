package docker

import (
	"context"
	"fmt"
	"io"
	"time"

	"surn/internal/command"
)

// Only managed named volumes are mounted; helpers have no network or host binds.
func (d *Docker) volumeHelper(ctx context.Context, volumeID int64, readonly bool, input io.Reader, output io.Writer, script string) error {
	return d.volumeHelperName(ctx, d.volume(volumeID), readonly, input, output, script)
}

func (d *Docker) volumeHelperName(ctx context.Context, volumeName string, readonly bool, input io.Reader, output io.Writer, script string) error {
	// Inspect first: docker run would silently create a missing (empty) volume.
	if _, err := d.run(ctx, nil, "volume", "inspect", volumeName); err != nil {
		return err
	}
	name := fmt.Sprintf("%s-backup-helper-%d", d.Prefix, time.Now().UnixNano())
	mount := "type=volume,src=" + volumeName + ",dst=/data"
	if readonly {
		mount += ",readonly"
	}
	args := []string{"run", "--rm", "--interactive", "--name", name, "--network", "none", "--read-only", "--security-opt", "no-new-privileges", "--cap-drop", "ALL", "--cap-add", "DAC_OVERRIDE", "--cap-add", "CHOWN", "--cap-add", "FOWNER", "--pids-limit", "64", "--memory", "128m", "--mount", mount, "busybox:1.37", "sh", "-eu", "-c", script}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_, _ = d.run(cleanup, nil, "rm", "--force", name)
	}()
	return command.Stream(ctx, input, output, dockerEnv(), "docker", args...)
}

func (d *Docker) BackupVolume(ctx context.Context, volumeID int64, out io.Writer) error {
	return d.volumeHelper(ctx, volumeID, true, nil, out, "cd /data; tar czf - .")
}

func (d *Docker) RestoreVolume(ctx context.Context, volumeID int64, in io.Reader) error {
	return d.volumeHelper(ctx, volumeID, false, in, io.Discard, "find /data -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +; cd /data; tar xzpf -")
}

// VerifyVolumeRestore extracts an archive into a temporary isolated volume and removes it on return.
func (d *Docker) VerifyVolumeRestore(ctx context.Context, _ int64, in io.Reader) error {
	volumeName := fmt.Sprintf("%s-restore-check-%d", d.Prefix, time.Now().UnixNano())
	if _, err := d.run(ctx, nil, "volume", "create", "--label", "surn.instance="+d.Prefix, "--label", "surn.restore-check=true", volumeName); err != nil {
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_, _ = d.run(cleanup, nil, "volume", "rm", "--force", volumeName)
	}()
	return d.volumeHelperName(ctx, volumeName, false, in, io.Discard, "cd /data; tar xzpf -")
}
