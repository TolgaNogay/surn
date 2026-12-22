//go:build e2e

package docker

import (
	"bytes"
	"context"
	"fmt"
	"testing"
	"time"
)

func TestTaskProcessGroupCleanup(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), time.Minute)
	defer cancel()
	d := New(fmt.Sprintf("task-test-%d", time.Now().UnixNano()))
	args := append([]string{"run", "-d", "--name", d.container(1), "--network", "none"}, d.labels(1)...)
	if _, err := d.run(ctx, nil, append(args, "busybox:1.37", "sleep", "300")...); err != nil {
		t.Fatal(err)
	}
	defer func() {
		cleanup, done := context.WithTimeout(context.Background(), 10*time.Second)
		defer done()
		_, _ = d.run(cleanup, nil, "rm", "--force", d.container(1))
	}()
	var output bytes.Buffer
	if err := d.ExecTask(ctx, 1, 1, "printf stdout; printf stderr >&2", &output); err != nil {
		t.Fatal(err)
	}
	if output.String() != "stdoutstderr" && output.String() != "stderrstdout" {
		t.Fatalf("combined output: %q", output.String())
	}
	limited, done := context.WithTimeout(ctx, time.Second)
	err := d.ExecTask(limited, 1, 2, "sleep 3; touch /tmp/leaked", &output)
	done()
	if err == nil {
		t.Fatal("task exceeded timeout")
	}
	time.Sleep(3 * time.Second)
	if _, err := d.run(ctx, nil, "exec", d.container(1), "sh", "-c", "test ! -e /tmp/leaked"); err != nil {
		t.Fatal("task descendants survived cancellation", err)
	}
}
