package deployer

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"surn/internal/auth"
	"surn/internal/deployer/deploytest"
	"surn/internal/project"
	"surn/internal/store"
)

func TestRemoteRollbackChecksOutTargetCommit(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()

	p, err := st.CreateProject(ctx, "Blog", "")
	if err != nil {
		t.Fatal(err)
	}
	node, err := st.CreateRemoteServer(ctx, store.RemoteServer{
		Name: "node", Provider: "manual", SealedAddress: []byte{}, SSHUser: "root", SSHPort: 22, TimeoutSec: 10, Timezone: "UTC",
	}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	node.SealedAddress, err = auth.Seal(dir, fmt.Sprintf("remote-server:%d:address", node.ID), []byte("192.0.2.1"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := st.UpdateRemoteServer(ctx, node.ID, node, time.Now()); err != nil {
		t.Fatal(err)
	}
	app, err := st.CreateApp(ctx, p.Environments[0].ID, project.App{
		Name: "web", SourceType: "git", Repo: "https://github.com/ada/web", Branch: "main", Port: 3000, ServerID: node.ID,
	})
	if err != nil {
		t.Fatal(err)
	}

	const targetCommit = "1111111111111111111111111111111111111111"
	first, err := st.CreateDeployment(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetCommit(ctx, first.ID, targetCommit, "first"); err != nil {
		t.Fatal(err)
	}
	if err := st.Promote(ctx, first.ID, 3000); err != nil {
		t.Fatal(err)
	}
	second, err := st.CreateDeployment(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := st.SetCommit(ctx, second.ID, "2222222222222222222222222222222222222222", "second"); err != nil {
		t.Fatal(err)
	}
	if err := st.Promote(ctx, second.ID, 3000); err != nil {
		t.Fatal(err)
	}

	fake := &deploytest.Docker{}
	d := New(st, fake, fake, dir, Timing{BuildLimit: time.Minute, Health: time.Second, Interval: time.Millisecond, Drain: time.Millisecond})
	scripts := make(chan string, 1)
	d.remoteRunner = func(_ context.Context, _ store.RemoteServer, _ string, body string, _ io.Writer) error {
		scripts <- body
		return nil
	}
	done := make(chan struct{})
	go func() { d.Run(ctx); close(done) }()
	defer func() { cancel(); <-done }()

	if _, err := d.Rollback(ctx, app.ID, first.ID); err != nil {
		t.Fatal(err)
	}
	var script string
	select {
	case script = <-scripts:
	case <-time.After(5 * time.Second):
		t.Fatal("remote rollback did not run")
	}
	if !strings.Contains(script, targetCommit) {
		t.Fatalf("remote rollback script did not reference target commit %s:\n%s", targetCommit, script)
	}
	if !strings.Contains(script, "fetch") || !strings.Contains(script, "checkout") {
		t.Fatalf("remote rollback script did not fetch/checkout target commit:\n%s", script)
	}
}
