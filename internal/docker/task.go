package docker

import (
	"context"
	"fmt"
	"io"
	"strconv"
	"surn/internal/command"
	"time"
)

// The administrator's command is passed to the container's shell, never a host shell.
func (d *Docker) taskPIDFile(runID int64) string {
	return fmt.Sprintf("/tmp/.%s-task-%d", d.Prefix, runID)
}

func (d *Docker) StopTask(ctx context.Context, id, runID int64) error {
	containers, err := d.Containers(ctx)
	if err != nil {
		return err
	}
	if !containers[id] {
		return nil
	}
	const stop = `if [ -f "$1" ]; then pid=$(cat "$1"); case "$pid" in ''|*[!0-9]*) exit 1;; esac; kill -KILL -- "-$pid" 2>/dev/null || true; rm -f "$1"; fi`
	_, err = d.run(ctx, nil, "exec", d.container(id), "sh", "-c", stop, "_", d.taskPIDFile(runID))
	return err
}

func (d *Docker) ExecTask(ctx context.Context, id, runID int64, script string, out io.Writer) (err error) {
	deadline, ok := ctx.Deadline()
	if !ok {
		return fmt.Errorf("task requires a deadline")
	}
	seconds := max(1, int(time.Until(deadline).Seconds())+1)
	pidFile := d.taskPIDFile(runID)
	// Killing the docker CLI alone would leave its exec process alive. Give the
	// command its own container process group, bound it inside the container and
	// clean up that group on cancellation as well as successful completion.
	const wrapper = `command -v setsid >/dev/null && command -v timeout >/dev/null || { echo 'Scheduled tasks require sh, setsid and timeout in the image' >&2; exit 127; }
exec setsid sh -c 'umask 077; printf "%s" "$$" > "$1"; exec timeout -s KILL "$2" sh -c "$3"' _ "$1" "$2" "$3"`
	defer func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if cleanupErr := d.StopTask(cleanup, id, runID); err == nil {
			err = cleanupErr
		}
	}()
	return command.StreamCombined(ctx, nil, out, dockerEnv(), "docker", "exec", d.container(id), "sh", "-c", wrapper, "_", pidFile, strconv.Itoa(seconds), script)
}
