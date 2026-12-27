// Package deploytest has stand-ins for Docker and Caddy.
package deploytest

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"sync"

	"surn/internal/docker"
)

func (f *Docker) ExecTask(ctx context.Context, id, runID int64, script string, out io.Writer) error {
	if err := f.do(ctx, "exec-task %d %s", id, script); err != nil {
		return err
	}
	_, err := io.WriteString(out, "task output\n")
	return err
}

func (f *Docker) StopTask(ctx context.Context, id, runID int64) error {
	return f.do(ctx, "stop-task %d %d", id, runID)
}

func (f *Docker) BackupVolume(ctx context.Context, id int64, out io.Writer) error {
	if err := f.do(ctx, "backup-volume %d", id); err != nil {
		return err
	}
	gz := gzip.NewWriter(out)
	tw := tar.NewWriter(gz)
	if err := tw.WriteHeader(&tar.Header{Name: "data.txt", Mode: 0600, Size: 5}); err != nil {
		return err
	}
	if _, err := io.WriteString(tw, "hello"); err != nil {
		return err
	}
	if err := tw.Close(); err != nil {
		return err
	}
	return gz.Close()
}

func (f *Docker) RestoreVolume(ctx context.Context, id int64, in io.Reader) error {
	if err := f.do(ctx, "restore-volume %d", id); err != nil {
		return err
	}
	_, err := io.Copy(io.Discard, in)
	return err
}

func (f *Docker) VerifyVolumeRestore(ctx context.Context, id int64, in io.Reader) error {
	if err := f.do(ctx, "verify-volume-restore %d", id); err != nil {
		return err
	}
	_, err := io.Copy(io.Discard, in)
	return err
}

// Docker remembers what it was asked to do. Set the fields before using it.
type Docker struct {
	mu         sync.Mutex
	calls      []string
	containers map[int64]bool
	routes     []docker.Route
	started    docker.Spec
	built      docker.BuildOpts

	// Hook runs before every call, such as "build 3", and can make it fail.
	Hook func(ctx context.Context, call string) error
	// Status is the answer to health checks, 200 if zero.
	Status int
	// Crash makes every new container stop at once.
	Crash bool
}

func (f *Docker) do(ctx context.Context, format string, args ...any) error {
	call := fmt.Sprintf(format, args...)
	if err := f.hook(ctx, call); err != nil {
		return err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, call)
	return nil
}

// SetHook changes Hook while the deployer runs.
func (f *Docker) SetHook(hook func(ctx context.Context, call string) error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.Hook = hook
}

func (f *Docker) hook(ctx context.Context, call string) error {
	f.mu.Lock()
	hook := f.Hook
	f.mu.Unlock()
	if hook == nil {
		return nil
	}
	return hook(ctx, call)
}

func (f *Docker) set(id int64, running, exists bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.containers == nil {
		f.containers = map[int64]bool{}
	}
	if f.containers[id] = running; !exists {
		delete(f.containers, id)
	}
}

// Calls returns what changed something so far.
func (f *Docker) Calls() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.calls)
}

// Started returns how the last container was started.
func (f *Docker) Started() docker.Spec {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.started
}

// Built returns the options passed to the last build.
func (f *Docker) Built() docker.BuildOpts {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.built
}

// Routes returns what the proxy serves.
func (f *Docker) Routes() []docker.Route {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.routes)
}

func (f *Docker) Containers(ctx context.Context) (map[int64]bool, error) {
	if err := f.hook(ctx, "containers"); err != nil {
		return nil, err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	return maps.Clone(f.containers), nil
}

func (f *Docker) Ready(ctx context.Context) error {
	return f.hook(ctx, "ready")
}

func (f *Docker) Checkout(ctx context.Context, repo, branch, dest string, log io.Writer) (docker.Commit, error) {
	return docker.Commit{Hash: "0123456789abcdef", Message: "Fix it"}, f.do(ctx, "checkout %s %s", repo, branch)
}

func (f *Docker) CheckoutCommit(ctx context.Context, repo, commit, dest string, log io.Writer) (docker.Commit, error) {
	short := commit
	if len(short) > 7 {
		short = short[:7]
	}
	return docker.Commit{Hash: commit, Message: "Rollback " + short}, f.do(ctx, "checkout-commit %s %s", repo, commit)
}

func (f *Docker) CheckoutWithSSH(ctx context.Context, repo, ref, dest, privateKeyPEM, knownHosts string, isCommit bool, log io.Writer) (docker.Commit, error) {
	return docker.Commit{Hash: "0123456789abcdef", Message: "SSH checkout"}, f.do(ctx, "checkout-ssh %s %s", repo, ref)
}

func (f *Docker) CheckoutWithToken(ctx context.Context, repo, ref, dest, username, token string, isCommit bool, log io.Writer) (docker.Commit, error) {
	return docker.Commit{Hash: "0123456789abcdef", Message: "Token checkout"}, f.do(ctx, "checkout-token %s %s", repo, ref)
}

func (f *Docker) Build(ctx context.Context, dir string, id int64, opts docker.BuildOpts, log io.Writer) error {
	fmt.Fprintln(log, "\x1b[32mbuild output\x1b[0m")
	err := f.do(ctx, "build %d", id)
	if err == nil {
		f.mu.Lock()
		f.built = opts
		f.mu.Unlock()
	}
	return err
}

func (f *Docker) PullImage(ctx context.Context, image string, id int64, log io.Writer) error {
	fmt.Fprintf(log, "pulling %s\n", image)
	return f.do(ctx, "pull %s %d", image, id)
}

func (f *Docker) DeployCompose(ctx context.Context, s docker.ComposeSpec, log io.Writer) error {
	fmt.Fprintf(log, "compose up %s\n", s.PrimaryService)
	err := f.do(ctx, "compose %d", s.Deployment)
	if err == nil {
		f.set(s.Deployment, !f.Crash, true)
		f.mu.Lock()
		f.started = docker.Spec{Deployment: s.Deployment, Project: s.Project, App: s.App, Port: s.Port, Alias: s.Alias, Env: s.Env}
		f.mu.Unlock()
	}
	return err
}

func (f *Docker) RemoveCompose(ctx context.Context, _ string, appID int64) error {
	return f.do(ctx, "compose-down %d", appID)
}

func (f *Docker) Start(ctx context.Context, s docker.Spec) error {
	err := f.do(ctx, "start %d", s.Deployment)
	if err == nil {
		f.set(s.Deployment, !f.Crash, true)
		f.mu.Lock()
		f.started = s
		f.mu.Unlock()
	}
	return err
}

func (f *Docker) State(_ context.Context, id int64) (docker.State, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	running, ok := f.containers[id]
	if !ok {
		return docker.State{}, errors.New("no such container")
	}
	return docker.State{Running: running, ExitCode: 3, HostPort: "1"}, nil
}

func (f *Docker) Probe(context.Context, string, string, string) (int, error) {
	if f.Status == 0 {
		return 200, nil
	}
	return f.Status, nil
}

func (f *Docker) ProbeTCP(context.Context, string) error {
	if f.Status >= 500 {
		return errors.New("connection refused")
	}
	return nil
}

func (f *Docker) KeepRunning(ctx context.Context, id int64) error { return f.do(ctx, "keep %d", id) }

func (f *Docker) Logs(context.Context, int64, int) (string, error) { return "app output\n", nil }

func (f *Docker) Stop(ctx context.Context, id int64) error {
	err := f.do(ctx, "stop %d", id)
	if err == nil {
		f.set(id, false, true)
	}
	return err
}

func (f *Docker) Resume(ctx context.Context, id int64) error {
	err := f.do(ctx, "resume %d", id)
	if err == nil {
		f.set(id, true, true)
	}
	return err
}

func (f *Docker) Remove(ctx context.Context, id int64) error {
	f.mu.Lock()
	_, ok := f.containers[id]
	f.mu.Unlock()
	if !ok {
		return nil
	}
	err := f.do(ctx, "remove %d", id)
	if err == nil {
		f.set(id, false, false)
	}
	return err
}

func (f *Docker) Clean(context.Context, func(int64) bool) error { return nil }

func (f *Docker) RemoveVolume(context.Context, int64) error { return nil }

func (f *Docker) ListFiles(ctx context.Context, id int64, dir string) ([]docker.ContainerFile, error) {
	return []docker.ContainerFile{{Name: "app.txt", Kind: "file", Size: 5}}, nil
}

func (f *Docker) ReadFile(ctx context.Context, id int64, path string, maxBytes int64) ([]byte, error) {
	return []byte("hello"), nil
}

func (f *Docker) Apply(ctx context.Context, routes []docker.Route) error {
	err := f.do(ctx, "apply %d", len(routes))
	if err == nil {
		f.mu.Lock()
		f.routes = routes
		f.mu.Unlock()
	}
	return err
}

func (f *Docker) URL(domain string) string { return "https://" + domain }
