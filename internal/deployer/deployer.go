// Package deployer puts apps online, one deployment at a time.
package deployer

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"surn/internal/command"
	"surn/internal/docker"
	"surn/internal/problem"
	"surn/internal/store"
)

// Engine builds and runs apps. docker.Docker is the real one.
type Engine interface {
	Ready(ctx context.Context) error
	Checkout(ctx context.Context, repo, branch, dest string, log io.Writer) (docker.Commit, error)
	Build(ctx context.Context, dir string, deployment int64, log io.Writer) error
	Start(ctx context.Context, s docker.Spec) error
	State(ctx context.Context, deployment int64) (docker.State, error)
	Probe(ctx context.Context, hostPort, domain string) (status int, err error)
	KeepRunning(ctx context.Context, deployment int64) error
	Logs(ctx context.Context, deployment int64, lines int) (string, error)
	Stop(ctx context.Context, deployment int64) error
	Resume(ctx context.Context, deployment int64) error
	Containers(ctx context.Context) (map[int64]bool, error)
	Remove(ctx context.Context, deployment int64) error
	Clean(ctx context.Context, keep func(deployment int64) bool) error
}

// Proxy brings visitors to the apps. docker.Caddy is the real one.
type Proxy interface {
	Apply(ctx context.Context, routes []docker.Route) error
	URL(domain string) string
}

// Timing is short in tests.
type Timing struct {
	BuildLimit time.Duration // for fetching and building
	Health     time.Duration // for the first good answer of a new version
	Interval   time.Duration // between two health checks
	Drain      time.Duration // in which the old version finishes its last requests
}

var Usual = Timing{BuildLimit: 30 * time.Minute, Health: time.Minute, Interval: time.Second, Drain: 10 * time.Second}

const keptDeployments = 30 // per app

var (
	ErrNotActive   = errors.New("deployment is not active")
	ErrNotDeployed = errors.New("app is not deployed")

	errCancelled = errors.New("cancelled")
)

// failure is an error with the code that the panel explains.
type failure struct {
	code problem.Code
	err  error
}

func (f *failure) Error() string { return fmt.Sprintf("%s: %v", f.code, f.err) }
func (f *failure) Unwrap() error { return f.err }

type Deployer struct {
	store   *store.Store
	engine  Engine
	proxy   Proxy
	dataDir string
	timing  Timing
	wake    chan struct{}

	// switching is held while routes or containers change, so that they always fit together.
	switching sync.Mutex

	mu     sync.Mutex
	active store.Deployment // the one being deployed, or zero
	cancel context.CancelCauseFunc
	keep   map[int64]bool // not live, but not to be removed yet
}

func New(st *store.Store, engine Engine, proxy Proxy, dataDir string, timing Timing) *Deployer {
	return &Deployer{store: st, engine: engine, proxy: proxy, dataDir: dataDir, timing: timing, wake: make(chan struct{}, 1), keep: map[int64]bool{}}
}

// Run works through the queue until ctx ends.
func (d *Deployer) Run(ctx context.Context) {
	if err := d.store.FailInterrupted(ctx, problem.DeployInterrupted); err != nil && ctx.Err() == nil {
		log.Printf("deployments: %v", err)
	}
	os.RemoveAll(filepath.Join(d.dataDir, "work"))
	if err := d.Sync(ctx); err != nil && ctx.Err() == nil {
		log.Printf("restore websites: %v", err)
	}
	for ctx.Err() == nil {
		dep, jobCtx, err := d.claim(ctx)
		if err == nil {
			d.deploy(jobCtx, dep)
			continue
		}
		if !errors.Is(err, store.ErrNotFound) && ctx.Err() == nil {
			log.Printf("deployments: %v", err)
		}
		select {
		case <-ctx.Done():
		case <-d.wake:
		case <-time.After(time.Minute):
		}
	}
}

// claim is one step under the lock, so that Cancel finds a deployment either in the queue or active.
func (d *Deployer) claim(ctx context.Context) (store.Deployment, context.Context, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	dep, err := d.store.ClaimDeployment(ctx)
	if err != nil {
		return dep, nil, err
	}
	ctx, d.cancel = context.WithCancelCause(ctx)
	d.active = dep
	d.keep[dep.ID] = true
	return dep, ctx, nil
}

func (d *Deployer) release(id int64) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.active.ID == id {
		d.cancel(nil)
		d.active = store.Deployment{}
	}
	delete(d.keep, id)
}

// Deploy puts an app in the queue.
func (d *Deployer) Deploy(ctx context.Context, appID int64) (store.Deployment, error) {
	dep, err := d.store.CreateDeployment(ctx, appID)
	if err != nil {
		return dep, err
	}
	select {
	case d.wake <- struct{}{}:
	default: // already awake
	}
	gone, err := d.store.PruneDeployments(ctx, appID, keptDeployments)
	if err != nil {
		log.Printf("prune deployments: %v", err)
	}
	d.removeLogs(gone)
	return dep, nil
}

// Cancel stops a deployment that waits or runs. What is online stays as it is.
func (d *Deployer) Cancel(ctx context.Context, id int64) error {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.active.ID == id && id != 0 {
		d.cancel(errCancelled)
		return nil
	}
	if ok, err := d.store.CancelQueued(ctx, id); err != nil || ok {
		return err
	}
	return ErrNotActive
}

func (d *Deployer) deploy(ctx context.Context, dep store.Deployment) {
	defer d.release(dep.ID)
	out, err := d.createLog(dep.ID)
	if err != nil {
		log.Printf("deployment %d: %v", dep.ID, err)
		d.store.Finish(context.WithoutCancel(ctx), dep.ID, store.Failed, problem.Internal)
		return
	}
	defer out.Close()
	work := filepath.Join(d.dataDir, "work", fmt.Sprint(dep.ID))
	old, err := d.putOnline(ctx, dep, work, out)
	os.RemoveAll(work)
	if err != nil {
		d.fail(ctx, dep, err, out)
		return
	}
	if old != 0 {
		select {
		case <-ctx.Done():
		case <-time.After(d.timing.Drain):
		}
	}
	d.mu.Lock()
	delete(d.keep, old)
	d.mu.Unlock()
	// Also when the panel stops right now: the old version must not stay behind.
	cleanup, done := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer done()
	if err := d.Sync(cleanup); err != nil {
		log.Printf("clean up after deployment %d: %v", dep.ID, err)
	}
}

// fail records why a deployment did not go live and removes what it made.
func (d *Deployer) fail(ctx context.Context, dep store.Deployment, err error, out *logFile) {
	status, code := store.Failed, problem.Internal
	var known *failure
	switch {
	case errors.Is(context.Cause(ctx), errCancelled):
		status, code = store.Cancelled, ""
		out.step("Cancelled")
	case ctx.Err() != nil:
		code = problem.DeployInterrupted
		out.step("Interrupted, the panel stopped")
	case errors.As(err, &known):
		code = known.code
		out.step("Failed: %v", known.err)
	default:
		log.Printf("deployment %d: %v", dep.ID, err)
		out.step("Failed: %v", err)
	}
	cleanup, done := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer done()
	d.switching.Lock()
	if err := d.engine.Remove(cleanup, dep.ID); err != nil && code != problem.DockerUnavailable {
		log.Printf("clean up after deployment %d: %v", dep.ID, err)
	}
	if err := d.engine.Clean(cleanup, func(id int64) bool { return id != dep.ID }); err != nil && code != problem.DockerUnavailable {
		log.Printf("clean up after deployment %d: %v", dep.ID, err)
	}
	d.switching.Unlock()
	if err := d.store.Finish(cleanup, dep.ID, status, code); err != nil && !errors.Is(err, store.ErrNotFound) {
		log.Printf("deployment %d: %v", dep.ID, err)
	}
}

// putOnline returns the deployment that was live before, which still runs, or 0.
func (d *Deployer) putOnline(ctx context.Context, dep store.Deployment, work string, out *logFile) (old int64, err error) {
	app, err := d.store.App(ctx, dep.AppID)
	if err != nil {
		return 0, err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return 0, &failure{problem.DockerUnavailable, err}
	}
	if err := d.build(ctx, dep, app, work, out); err != nil {
		return 0, err
	}

	env, err := d.Variables(ctx, app.ID)
	if err != nil {
		return 0, err
	}
	out.step("Starting the new version on port %d", app.Port)
	if err := d.store.SetStatus(ctx, dep.ID, store.Starting); err != nil {
		return 0, err
	}
	d.switching.Lock() // or a cleanup could remove the network before the app is in it
	err = d.engine.Start(ctx, docker.Spec{Deployment: dep.ID, Project: app.ProjectID, Port: app.Port, Alias: app.Alias(), Env: env})
	d.switching.Unlock()
	if err != nil {
		return 0, &failure{problem.DeployStart, err}
	}
	if err := d.waitHealthy(ctx, dep.ID, app, out); err != nil {
		if text, err := d.engine.Logs(context.WithoutCancel(ctx), dep.ID, 50); err == nil && text != "" {
			out.step("Last output of the app")
			io.WriteString(out, text+"\n")
		}
		return 0, err
	}
	if err := d.engine.KeepRunning(ctx, dep.ID); err != nil {
		return 0, err
	}
	return d.switchTo(ctx, dep, app.Port, out)
}

func (d *Deployer) build(ctx context.Context, dep store.Deployment, app store.App, work string, out *logFile) error {
	limited, done := context.WithTimeoutCause(ctx, d.timing.BuildLimit, fmt.Errorf("took longer than %v", d.timing.BuildLimit))
	defer done()
	if err := os.MkdirAll(filepath.Dir(work), 0o700); err != nil {
		return err
	}
	out.step("%s", strings.TrimSpace("Fetching "+app.Repo+" "+app.Branch))
	commit, err := d.engine.Checkout(limited, app.Repo, app.Branch, work, out)
	if errors.Is(err, docker.ErrNoBranch) {
		return &failure{problem.DeployNoBranch, err}
	}
	if err != nil {
		return &failure{problem.DeployCheckout, withoutOutput(err)}
	}
	if err := d.store.SetCommit(ctx, dep.ID, commit.Hash, commit.Message); err != nil {
		return err
	}
	out.step("Building %.7s %s", commit.Hash, commit.Message)
	switch err := d.engine.Build(limited, work, dep.ID, out); {
	case errors.Is(err, docker.ErrNoDockerfile):
		return &failure{problem.DeployNoDockerfile, err}
	case err != nil:
		return &failure{problem.DeployBuild, withoutOutput(err)}
	}
	return nil
}

// withoutOutput is for programs that have already written what they say to the log.
func withoutOutput(err error) error {
	var ran *command.Error
	if errors.As(err, &ran) {
		return ran.Err
	}
	return err
}

func (d *Deployer) waitHealthy(ctx context.Context, id int64, app store.App, out *logFile) error {
	out.step("Waiting for an answer")
	last := errors.New("no answer")
	for deadline := time.Now().Add(d.timing.Health); time.Now().Before(deadline); {
		state, err := d.engine.State(ctx, id)
		if err != nil {
			return &failure{problem.DeployStart, err}
		}
		if !state.Running {
			return &failure{problem.DeployCrashed, fmt.Errorf("the app stopped with exit code %d", state.ExitCode)}
		}
		status, err := d.engine.Probe(ctx, state.HostPort, app.Domain)
		if err == nil && status < 500 {
			fmt.Fprintf(out, "The app answered with status %d\n", status)
			return nil
		}
		if last = err; err == nil {
			last = fmt.Errorf("it answered with status %d", status)
		}
		select {
		case <-ctx.Done():
			return context.Cause(ctx)
		case <-time.After(d.timing.Interval):
		}
	}
	return &failure{problem.DeployUnhealthy,
		fmt.Errorf("no good answer within %v (%v). The app has to listen on 0.0.0.0, port %d", d.timing.Health, last, app.Port)}
}

// switchTo sends the visitors to a deployment that runs. Caddy comes first and the
// database second: if the panel dies in between, Sync returns to the old version.
func (d *Deployer) switchTo(ctx context.Context, dep store.Deployment, port int, out *logFile) (old int64, err error) {
	d.switching.Lock()
	defer d.switching.Unlock()
	if ctx.Err() != nil {
		return 0, context.Cause(ctx)
	}
	// From here on it is done completely or not at all.
	ctx, done := context.WithTimeout(context.WithoutCancel(ctx), time.Minute)
	defer done()
	app, err := d.store.App(ctx, dep.AppID) // again, the domain may have changed during the build
	if err != nil {
		return 0, err
	}
	live, err := d.store.LiveDeployments(ctx)
	if err != nil {
		return 0, err
	}
	next := []store.LiveDeployment{{ID: dep.ID, AppID: app.ID, ProjectID: app.ProjectID, Domain: app.Domain, Port: port}}
	for _, l := range live {
		if l.AppID != app.ID {
			next = append(next, l)
		}
	}
	if app.Domain != "" {
		out.step("Sending visitors of %s to the new version", app.Domain)
	}
	if err := d.applyRoutes(ctx, next); err != nil {
		return 0, err
	}
	out.step("Live") // before the status, so that the log is complete when the panel sees it
	if err := d.store.Promote(ctx, dep.ID, port); err != nil {
		if back := d.applyRoutes(ctx, live); back != nil {
			log.Printf("return to the old version: %v", back)
		}
		return 0, err
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if app.Live != 0 {
		d.keep[app.Live] = true
	}
	return app.Live, nil
}

func (d *Deployer) applyRoutes(ctx context.Context, live []store.LiveDeployment) error {
	routes := []docker.Route{}
	for _, l := range live {
		if l.Domain != "" {
			routes = append(routes, docker.Route{Domain: l.Domain, Deployment: l.ID, Project: l.ProjectID, Port: l.Port})
		}
	}
	err := d.proxy.Apply(ctx, routes)
	switch {
	case errors.Is(err, docker.ErrPortInUse):
		return &failure{problem.ProxyPortUsed, err}
	case err != nil:
		return &failure{problem.ProxyFailed, err}
	}
	return nil
}

// Sync makes Docker match the database: it routes the domains of what is live, and
// then removes what is not. After an error nothing is removed.
func (d *Deployer) Sync(ctx context.Context) error {
	d.switching.Lock()
	defer d.switching.Unlock()
	if ever, err := d.store.EverDeployed(ctx); err != nil || !ever {
		return err
	}
	live, err := d.store.LiveDeployments(ctx)
	if err != nil {
		return err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return &failure{problem.DockerUnavailable, err}
	}
	if err := d.applyRoutes(ctx, live); err != nil {
		return err
	}
	keep := map[int64]bool{}
	d.mu.Lock()
	for id := range d.keep {
		keep[id] = true
	}
	d.mu.Unlock()
	for _, l := range live {
		keep[l.ID] = true
	}
	found, err := d.engine.Containers(ctx)
	if err != nil {
		return err
	}
	for id := range found {
		if !keep[id] {
			if err := d.engine.Remove(ctx, id); err != nil {
				return err
			}
		}
	}
	return d.engine.Clean(ctx, func(id int64) bool { return keep[id] })
}

// RemoveApp deletes an app with everything that runs for it.
func (d *Deployer) RemoveApp(ctx context.Context, appID int64) error {
	list, err := d.store.Deployments(ctx, appID)
	if err != nil {
		return err
	}
	if err := d.store.DeleteApp(ctx, appID); err != nil {
		return err
	}
	d.mu.Lock()
	if d.active.AppID == appID {
		d.cancel(errCancelled)
	}
	d.mu.Unlock()
	ids := make([]int64, len(list))
	for i, dep := range list {
		ids[i] = dep.ID
	}
	d.removeLogs(ids)
	// Gone from the panel in any case. Without Docker the rest follows at the next Sync.
	if err := d.Sync(ctx); err != nil {
		log.Printf("clean up after deleting an app: %v", err)
	}
	return nil
}

func (d *Deployer) removeLogs(ids []int64) {
	for _, id := range ids {
		os.Remove(d.logPath(id))
	}
}

func (d *Deployer) live(ctx context.Context, appID int64) (int64, error) {
	app, err := d.store.App(ctx, appID)
	if err == nil && app.Live == 0 {
		err = ErrNotDeployed
	}
	return app.Live, err
}

// Stop takes an app offline until Resume or the next deployment, also across a reboot.
func (d *Deployer) Stop(ctx context.Context, appID int64) error {
	return d.withLive(ctx, appID, d.engine.Stop)
}

func (d *Deployer) Resume(ctx context.Context, appID int64) error {
	return d.withLive(ctx, appID, d.engine.Resume)
}

func (d *Deployer) withLive(ctx context.Context, appID int64, action func(context.Context, int64) error) error {
	d.switching.Lock()
	defer d.switching.Unlock()
	id, err := d.live(ctx, appID)
	if err != nil {
		return err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return &failure{problem.DockerUnavailable, err}
	}
	return action(ctx, id)
}

// AppLog returns what the live version printed last.
func (d *Deployer) AppLog(ctx context.Context, appID int64) (string, error) {
	id, err := d.live(ctx, appID)
	if err != nil {
		return "", err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return "", &failure{problem.DockerUnavailable, err}
	}
	text, err := d.engine.Logs(ctx, id, 500)
	return escapes.ReplaceAllString(text, ""), err
}

// Ready reports whether Docker can be used.
func (d *Deployer) Ready(ctx context.Context) bool {
	ctx, done := context.WithTimeout(ctx, 3*time.Second)
	defer done()
	return d.engine.Ready(ctx) == nil
}

// Running returns the deployments that have a container, and whether it runs.
func (d *Deployer) Running(ctx context.Context) (map[int64]bool, error) {
	ctx, done := context.WithTimeout(ctx, 5*time.Second)
	defer done()
	return d.engine.Containers(ctx)
}

// URL is where visitors find a domain, or empty without one.
func (d *Deployer) URL(domain string) string {
	if domain == "" {
		return ""
	}
	return d.proxy.URL(domain)
}

// ProblemOf returns the code for an error that the panel can explain.
func ProblemOf(err error) (problem.Code, bool) {
	var known *failure
	switch {
	case errors.Is(err, ErrNotActive):
		return problem.DeploymentNotActive, true
	case errors.Is(err, ErrNotDeployed):
		return problem.NotDeployed, true
	case errors.As(err, &known):
		return known.code, true
	}
	return "", false
}
