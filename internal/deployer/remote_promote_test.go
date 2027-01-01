package deployer

import (
	"context"
	"fmt"
	"io"
	"path/filepath"
	"testing"
	"time"

	"surn/internal/auth"
	"surn/internal/deployer/deploytest"
	"surn/internal/project"
	"surn/internal/store"
)

func TestRemoteDeployBecomesLiveWithoutLocalRoute(t *testing.T) {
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
		Name: "web", SourceType: "image", Image: "nginx:alpine", Domain: "remote.example.com", Port: 3000, ServerID: node.ID,
	})
	if err != nil {
		t.Fatal(err)
	}

	fake := &deploytest.Docker{}
	d := New(st, fake, fake, dir, Timing{BuildLimit: time.Minute, Health: time.Second, Interval: time.Millisecond, Drain: time.Millisecond})
	called := make(chan struct{})
	d.remoteRunner = func(context.Context, store.RemoteServer, string, string, io.Writer) error {
		close(called)
		return nil
	}
	done := make(chan struct{})
	go func() { d.Run(ctx); close(done) }()
	defer func() { cancel(); <-done }()

	dep, err := d.Deploy(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	select {
	case <-called:
	case <-time.After(5 * time.Second):
		t.Fatal("remote deployment did not run")
	}

	deadline := time.Now().Add(2 * time.Second)
	var got store.Deployment
	for {
		got, err = st.Deployment(ctx, dep.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Status == store.Live {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("deployment status = %q, want live", got.Status)
		}
		time.Sleep(2 * time.Millisecond)
	}
	latest, err := st.App(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	if latest.Live != dep.ID {
		t.Fatalf("app.Live = %d, want %d", latest.Live, dep.ID)
	}
	for _, r := range fake.Routes() {
		if r.Domain == "remote.example.com" {
			t.Fatalf("remote app was routed through local proxy: %+v", r)
		}
	}
}
