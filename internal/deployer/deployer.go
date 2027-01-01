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

	"golang.org/x/crypto/bcrypt"

	"surn/internal/catalog"
	"surn/internal/command"
	"surn/internal/docker"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

// Engine builds and runs apps. docker.Docker is the real one.
type Engine interface {
	Ready(ctx context.Context) error
	Checkout(ctx context.Context, repo, branch, dest string, log io.Writer) (docker.Commit, error)
	CheckoutCommit(ctx context.Context, repo, commit, dest string, log io.Writer) (docker.Commit, error)
	CheckoutWithSSH(ctx context.Context, repo, ref, dest, privateKeyPEM, knownHosts string, isCommit bool, log io.Writer) (docker.Commit, error)
	CheckoutWithToken(ctx context.Context, repo, ref, dest, username, token string, isCommit bool, log io.Writer) (docker.Commit, error)
	Build(ctx context.Context, dir string, deployment int64, opts docker.BuildOpts, log io.Writer) error
	PullImage(ctx context.Context, image string, deployment int64, log io.Writer) error
	DeployCompose(ctx context.Context, s docker.ComposeSpec, log io.Writer) error
	RemoveCompose(ctx context.Context, stackDir string, appID int64) error
	Start(ctx context.Context, s docker.Spec) error
	State(ctx context.Context, deployment int64) (docker.State, error)
	Probe(ctx context.Context, hostPort, domain, healthPath string) (status int, err error)
	ProbeTCP(ctx context.Context, hostPort string) error
	KeepRunning(ctx context.Context, deployment int64) error
	Logs(ctx context.Context, deployment int64, lines int) (string, error)
	Stop(ctx context.Context, deployment int64) error
	Resume(ctx context.Context, deployment int64) error
	Containers(ctx context.Context) (map[int64]bool, error)
	Remove(ctx context.Context, deployment int64) error
	Clean(ctx context.Context, keep func(deployment int64) bool) error
	RemoveVolume(ctx context.Context, volumeID int64) error
	ListFiles(ctx context.Context, deployment int64, dirPath string) ([]docker.ContainerFile, error)
	ReadFile(ctx context.Context, deployment int64, filePath string, maxBytes int64) ([]byte, error)
	BackupVolume(ctx context.Context, volumeID int64, out io.Writer) error
	RestoreVolume(ctx context.Context, volumeID int64, in io.Reader) error
	VerifyVolumeRestore(ctx context.Context, volumeID int64, in io.Reader) error
	ExecTask(ctx context.Context, deployment, runID int64, command string, out io.Writer) error
	StopTask(ctx context.Context, deployment, runID int64) error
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

var Usual = Timing{BuildLimit: 30 * time.Minute, Health: time.Minute, Interval: 300 * time.Millisecond, Drain: 2 * time.Second}

const keptDeployments = 30 // per app

var (
	ErrNotActive      = errors.New("deployment is not active")
	ErrNotDeployed    = errors.New("app is not deployed")
	ErrCannotRollback = store.ErrCannotRollback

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
	store        *store.Store
	engine       Engine
	proxy        Proxy
	dataDir      string
	timing       Timing
	wake         chan struct{}
	remoteRunner func(ctx context.Context, srv store.RemoteServer, addr, script string, out io.Writer) error

	// switching is held while routes or containers change, so that they always fit together.
	switching sync.Mutex
	// Each app's backups exclude its deployments and container/volume mutations.
	maintenance sync.Map // app ID -> *sync.RWMutex

	mu               sync.Mutex
	active           store.Deployment // the one being deployed, or zero
	cancel           context.CancelCauseFunc
	keep             map[int64]bool // not live, but not to be removed yet
	taskSlots        chan struct{}
	interruptedTasks []store.AppTaskRun
}

// Health reports a fresh probe of the currently live deployment.
func (d *Deployer) Health(ctx context.Context, appID int64) (supported, healthy bool, status int, checkedAt time.Time, err error) {
	checkedAt = time.Now()
	a, err := d.store.App(ctx, appID)
	if err != nil {
		return false, false, 0, checkedAt, err
	}
	if a.Live == 0 {
		return false, false, 0, checkedAt, ErrNotDeployed
	}
	if a.ServerID != 0 {
		return false, false, 0, checkedAt, nil
	}
	state, err := d.engine.State(ctx, a.Live)
	if err != nil {
		return true, false, 0, checkedAt, err
	}
	if !state.Running {
		return true, false, 0, checkedAt, nil
	}
	if state.HostPort == "" {
		return true, false, 0, checkedAt, nil
	}
	if a.HealthMode == "tcp" {
		err = d.engine.ProbeTCP(ctx, state.HostPort)
		return true, err == nil, 0, checkedAt, err
	}
	status, err = d.engine.Probe(ctx, state.HostPort, a.Domain, a.HealthPath)
	return true, err == nil && status < 500, status, checkedAt, err
}

func New(st *store.Store, engine Engine, proxy Proxy, dataDir string, timing Timing) *Deployer {
	// Snapshot interrupted runs before the HTTP handler can accept new work.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var interrupted []store.AppTaskRun
	if st != nil {
		var err error
		interrupted, err = st.RunningAppTasks(ctx)
		if err != nil {
			log.Printf("read interrupted tasks: %v", err)
		}
	}
	return &Deployer{store: st, engine: engine, proxy: proxy, dataDir: dataDir, timing: timing, wake: make(chan struct{}, 1), keep: map[int64]bool{}, taskSlots: make(chan struct{}, 4), interruptedTasks: interrupted}
}

// Run works through the queue until ctx ends.
func (d *Deployer) Run(ctx context.Context) {
	taskCtx, stopTasks := context.WithCancel(ctx)
	tasksDone := make(chan struct{})
	go func() { d.runTasks(taskCtx); close(tasksDone) }()
	defer func() { stopTasks(); <-tasksDone }()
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
	return d.enqueue(ctx, appID, dep), nil
}

// Rollback queues a new deployment pinned to a previously live deployment's commit.
func (d *Deployer) Rollback(ctx context.Context, appID, targetDeploymentID int64) (store.Deployment, error) {
	dep, err := d.store.CreateRollbackDeployment(ctx, appID, targetDeploymentID)
	if err != nil {
		return dep, err
	}
	return d.enqueue(ctx, appID, dep), nil
}

func (d *Deployer) enqueue(ctx context.Context, appID int64, dep store.Deployment) store.Deployment {
	select {
	case d.wake <- struct{}{}:
	default: // already awake
	}
	gone, err := d.store.PruneDeployments(ctx, appID, keptDeployments)
	if err != nil {
		log.Printf("prune deployments: %v", err)
	}
	d.removeLogs(gone)
	return dep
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
	guard := d.appMaintenance(dep.AppID)
	guard.RLock()
	defer guard.RUnlock()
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

func (d *Deployer) defaultVariables(app store.App, commit string) map[string]string {
	return map[string]string{
		"SURN_APP_NAME":    app.Name,
		"SURN_ENVIRONMENT": app.Environment,
		"SURN_DOMAIN":      app.Domain,
		"SURN_URL":         d.URL(app.Domain),
		"SURN_BRANCH":      app.Branch,
		"SURN_COMMIT":      commit,
	}
}

// putOnline returns the deployment that was live before, which still runs, or 0.
func (d *Deployer) putOnline(ctx context.Context, dep store.Deployment, work string, out *logFile) (old int64, err error) {
	app, err := d.store.App(ctx, dep.AppID)
	if err != nil {
		return 0, err
	}
	cfg, err := d.store.VariableSettings(ctx, app.ID)
	if err != nil {
		return 0, err
	}
	vars, err := d.EffectiveVariables(ctx, app.ID, app.ProjectID)
	if err != nil {
		return 0, err
	}
	if cfg.LogValues != "show" {
		vals := make([]string, len(vars))
		for i, v := range vars {
			vals[i] = v.Value
		}
		out.setSecrets(vals)
	}
	if app.ServerID > 0 {
		return d.deployRemote(ctx, dep, app, vars, out)
	}
	if err := d.engine.Ready(ctx); err != nil {
		return 0, &failure{problem.DockerUnavailable, err}
	}
	volumes, err := d.store.Volumes(ctx, app.ID)
	if err != nil {
		return 0, err
	}
	mounts := make([]docker.Mount, len(volumes))
	for i, v := range volumes {
		mounts[i] = docker.Mount{ID: v.ID, Target: v.MountPath}
	}

	var commitHash string
	switch app.SourceType {
	case "", "git", "dockerfile":
		commitHash, err = d.build(ctx, dep, app, work, cfg, vars, out)
		if err != nil {
			return 0, err
		}
	case "image":
		limited, done := context.WithTimeoutCause(ctx, d.timing.BuildLimit, fmt.Errorf("took longer than %v", d.timing.BuildLimit))
		out.step("Pulling image %s (large images may take a few minutes to extract)", app.Image)
		pullErr := d.engine.PullImage(limited, app.Image, dep.ID, out)
		done()
		if pullErr != nil {
			return 0, &failure{problem.DeployBuild, withoutOutput(pullErr)}
		}
	case "compose":
		// Image pull and container creation happen in DeployCompose below.
	}

	env := map[string]string{}
	if cfg.IncludeDefaults {
		for k, v := range d.defaultVariables(app, commitHash) {
			env[k] = v
		}
	}
	for _, v := range vars {
		if v.Runtime {
			env[v.Name] = v.Value
		}
	}
	out.step("Starting the new version on port %d", app.Port)
	if err := d.store.SetStatus(ctx, dep.ID, store.Starting); err != nil {
		return 0, err
	}
	if app.SourceType == "compose" {
		out.step("Pulling and starting Compose stack (initial database setup may take 1-2 minutes)")
		limited, done := context.WithTimeoutCause(ctx, d.timing.BuildLimit, fmt.Errorf("took longer than %v", d.timing.BuildLimit))
		stackDir := filepath.Join(d.dataDir, "stacks", fmt.Sprint(app.ID))
		d.switching.Lock()
		err = d.engine.DeployCompose(limited, docker.ComposeSpec{
			Deployment:     dep.ID,
			Project:        app.ProjectID,
			App:            app.ID,
			Port:           app.Port,
			Alias:          app.Alias(),
			PrimaryService: app.PrimaryService,
			ComposeYAML:    app.ComposeYAML,
			Env:            env,
			StackDir:       stackDir,
		}, out)
		d.switching.Unlock()
		done()
	} else {
		var cmdArgs []string
		if app.Command != "" {
			cmdArgs = strings.Fields(app.Command)
		}
		var extraCaps, sysctls, extraPorts, extraBinds []string
		if tpl, ok := catalog.Find(app.TemplateID); ok {
			extraCaps = append(extraCaps, tpl.ExtraCaps...)
			sysctls = append(sysctls, tpl.Sysctls...)
			extraPorts = append(extraPorts, tpl.ExtraPorts...)
			extraBinds = append(extraBinds, tpl.ExtraBinds...)
		}
		if app.TemplateID == "wg-easy" {
			if len(extraCaps) == 0 {
				extraCaps = []string{"NET_ADMIN", "SYS_MODULE", "NET_RAW"}
			}
			if len(sysctls) == 0 {
				sysctls = []string{"net.ipv4.ip_forward=1", "net.ipv4.conf.all.src_valid_mark=1"}
			}
			// Auto-upgrade legacy plaintext PASSWORD to PASSWORD_HASH so existing wg-easy v14 apps boot cleanly.
			if plain := env["PASSWORD"]; plain != "" {
				if env["PASSWORD_HASH"] == "" {
					if hashed, hErr := bcrypt.GenerateFromPassword([]byte(plain), 10); hErr == nil {
						env["PASSWORD_HASH"] = string(hashed)
					}
				}
				delete(env, "PASSWORD")
			}
		}
		// Host-bound UDP/TCP extra ports (e.g. WireGuard 51820/udp) cannot overlap two containers at once.
		if len(extraPorts) > 0 && app.Live != 0 {
			_ = d.engine.Stop(ctx, app.Live)
		}
		d.switching.Lock() // or a cleanup could remove the network before the app is in it
		err = d.engine.Start(ctx, docker.Spec{
			Deployment: dep.ID,
			Project:    app.ProjectID,
			App:        app.ID,
			Port:       app.Port,
			Alias:      app.Alias(),
			Env:        env,
			Mounts:     mounts,
			MemoryMB:   app.MemoryMB,
			CPUs:       app.CPUs,
			PidsLimit:  app.PidsLimit,
			Command:    cmdArgs,
			ExtraCaps:  extraCaps,
			Sysctls:    sysctls,
			ExtraPorts: extraPorts,
			ExtraBinds: extraBinds,
		})
		d.switching.Unlock()
	}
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

func (d *Deployer) build(ctx context.Context, dep store.Deployment, app store.App, work string, cfg project.VariableSettings, vars []project.AppVariable, out *logFile) (string, error) {
	limited, done := context.WithTimeoutCause(ctx, d.timing.BuildLimit, fmt.Errorf("took longer than %v", d.timing.BuildLimit))
	defer done()
	if err := os.MkdirAll(filepath.Dir(work), 0o700); err != nil {
		return "", err
	}
	var commit docker.Commit
	var err error
	if app.SourceType == "dockerfile" && app.Repo == "" {
		if err := os.MkdirAll(work, 0o700); err != nil {
			return "", err
		}
		if err := os.WriteFile(filepath.Join(work, "Dockerfile"), []byte(app.ComposeYAML), 0o600); err != nil {
			return "", err
		}
		out.step("Building from inline Dockerfile")
	} else {
		var sshKeyPEM string
		if app.SSHKeyID > 0 {
			sshKeyPEM, err = d.SSHPrivateKey(ctx, app.SSHKeyID)
			if err != nil {
				return "", &failure{problem.DeployCheckout, err}
			}
		}
		knownHosts := filepath.Join(d.dataDir, "known_hosts")
		var gitUser, gitToken string
		if sshKeyPEM == "" {
			gitUser, gitToken = d.gitCredentials(ctx, app.Repo)
		}
		if dep.TargetCommit != "" {
			out.step("%s", strings.TrimSpace(fmt.Sprintf("Fetching %.7s from %s", dep.TargetCommit, app.Repo)))
			switch {
			case sshKeyPEM != "":
				commit, err = d.engine.CheckoutWithSSH(limited, app.Repo, dep.TargetCommit, work, sshKeyPEM, knownHosts, true, out)
			case gitToken != "":
				commit, err = d.engine.CheckoutWithToken(limited, app.Repo, dep.TargetCommit, work, gitUser, gitToken, true, out)
			default:
				commit, err = d.engine.CheckoutCommit(limited, app.Repo, dep.TargetCommit, work, out)
			}
		} else {
			out.step("%s", strings.TrimSpace("Fetching "+app.Repo+" "+app.Branch))
			switch {
			case sshKeyPEM != "":
				commit, err = d.engine.CheckoutWithSSH(limited, app.Repo, app.Branch, work, sshKeyPEM, knownHosts, false, out)
			case gitToken != "":
				commit, err = d.engine.CheckoutWithToken(limited, app.Repo, app.Branch, work, gitUser, gitToken, false, out)
			default:
				commit, err = d.engine.Checkout(limited, app.Repo, app.Branch, work, out)
			}
		}
		if errors.Is(err, docker.ErrNoBranch) {
			return "", &failure{problem.DeployNoBranch, err}
		}
		if err != nil {
			return "", &failure{problem.DeployCheckout, withoutOutput(err)}
		}
		if err := d.store.SetCommit(ctx, dep.ID, commit.Hash, commit.Message); err != nil {
			return "", err
		}
	}
	buildEnv := map[string]string{}
	hasBuildVars := false
	for _, v := range vars {
		if v.Buildtime {
			hasBuildVars = true
			buildEnv[v.Name] = v.Value
		}
	}
	if cfg.IncludeDefaults && hasBuildVars {
		for k, v := range d.defaultVariables(app, commit.Hash) {
			if _, exists := buildEnv[k]; !exists {
				buildEnv[k] = v
			}
		}
	} else if cfg.IncludeDefaults {
		buildEnv = d.defaultVariables(app, commit.Hash)
	}
	opts := docker.BuildOpts{Env: buildEnv, UseSecrets: cfg.BuildSecrets == "secrets"}
	out.step("Building %.7s %s", commit.Hash, commit.Message)
	switch err := d.engine.Build(limited, work, dep.ID, opts, out); {
	case errors.Is(err, docker.ErrNoDockerfile):
		return "", &failure{problem.DeployNoDockerfile, err}
	case err != nil:
		return "", &failure{problem.DeployBuild, withoutOutput(err)}
	}
	return commit.Hash, nil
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
	timeout := d.timing.Health
	if d.timing.Health >= Usual.Health {
		switch {
		case app.HealthTimeout > 0:
			timeout = time.Duration(app.HealthTimeout) * time.Second
		case app.Kind == "service" || app.Kind == "database" || app.SourceType == "compose":
			timeout = 3 * time.Minute
		}
	}
	last := errors.New("no answer")
	for deadline := time.Now().Add(timeout); time.Now().Before(deadline); {
		state, err := d.engine.State(ctx, id)
		if err != nil {
			return &failure{problem.DeployStart, err}
		}
		if !state.Running {
			return &failure{problem.DeployCrashed, fmt.Errorf("the app stopped with exit code %d", state.ExitCode)}
		}
		if app.HealthMode == "tcp" {
			if err := d.engine.ProbeTCP(ctx, state.HostPort); err == nil {
				fmt.Fprintf(out, "TCP port %d is reachable\n", app.Port)
				return nil
			} else {
				last = err
			}
		} else {
			status, err := d.engine.Probe(ctx, state.HostPort, app.Domain, app.HealthPath)
			if err == nil && status < 500 {
				fmt.Fprintf(out, "The app answered with status %d\n", status)
				return nil
			}
			if last = err; err == nil {
				last = fmt.Errorf("it answered with status %d", status)
			}
		}
		select {
		case <-ctx.Done():
			return context.Cause(ctx)
		case <-time.After(d.timing.Interval):
		}
	}
	return &failure{problem.DeployUnhealthy,
		fmt.Errorf("no good answer within %v (%v). The app has to listen on 0.0.0.0, port %d", timeout, last, app.Port)}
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
		if l.ServerID != 0 {
			continue // remote apps are published on their own server, not through the local proxy
		}
		if l.Domain != "" {
			domains, err := d.store.Domains(ctx, l.AppID)
			if err != nil {
				return err
			}
			for _, item := range domains {
				route := docker.Route{Domain: item.Host, Deployment: l.ID, Project: l.ProjectID, Port: l.Port, HTTP: item.HTTP, NoIndex: item.NoIndex}
				if item.Port != 0 {
					route.Port = item.Port
				}
				if item.Redirect {
					route.Redirect = d.DomainURL(domains[0])
					route.Permanent = domains[0].Permanent
				}
				routes = append(routes, route)
			}
		}
	}
	mailService, err := d.store.MailService(ctx)
	if err != nil {
		return err
	}
	if mailService.Enabled && mailService.RoundcubeEnabled && mailService.RoundcubeDomain != "" {
		instance, err := d.store.InstanceID(ctx)
		if err != nil {
			return err
		}
		prefix := "surn-" + instance
		routes = append(routes, docker.Route{
			Domain:   mailService.RoundcubeDomain,
			Upstream: prefix + "-roundcube:80",
			Network:  prefix + "-mail-net",
			NoIndex:  true,
		})
	}
	err = d.proxy.Apply(ctx, routes)
	switch {
	case errors.Is(err, docker.ErrPortInUse):
		return &failure{problem.ProxyPortUsed, err}
	case err != nil:
		return &failure{problem.ProxyFailed, err}
	}
	return nil
}

// RefreshProxy reapplies all public routes after a service outside the normal
// deployment flow (such as Mail/Roundcube) changes its desired route.
func (d *Deployer) RefreshProxy(ctx context.Context) error {
	d.switching.Lock()
	defer d.switching.Unlock()
	live, err := d.store.LiveDeployments(ctx)
	if err != nil {
		return err
	}
	return d.applyRoutes(ctx, live)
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
	// Cancel a build before waiting for its maintenance read lock.
	d.mu.Lock()
	if d.active.AppID == appID {
		d.cancel(errCancelled)
	}
	d.mu.Unlock()
	guard := d.appMaintenance(appID)
	guard.Lock()
	defer guard.Unlock()
	app, _ := d.store.App(ctx, appID)
	volumes, _ := d.store.Volumes(ctx, appID)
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
	_ = os.RemoveAll(filepath.Join(d.dataDir, "app-backups", fmt.Sprint(appID)))
	if app.SourceType == "compose" {
		_ = d.engine.RemoveCompose(ctx, filepath.Join(d.dataDir, "stacks", fmt.Sprint(appID)), appID)
	}
	// Gone from the panel in any case. Without Docker the rest follows at the next Sync.
	if err := d.Sync(ctx); err != nil {
		log.Printf("clean up after deleting an app: %v", err)
	}
	for _, v := range volumes {
		_ = d.engine.RemoveVolume(ctx, v.ID)
	}
	return nil
}

// DeleteVolume removes a persistent volume mapping and cleans up its Docker volume if available.
func (d *Deployer) DeleteVolume(ctx context.Context, appID, volumeID int64) error {
	guard := d.appMaintenance(appID)
	guard.Lock()
	defer guard.Unlock()
	if err := d.store.DeleteVolume(ctx, appID, volumeID); err != nil {
		return err
	}
	_ = d.engine.RemoveVolume(ctx, volumeID)
	return nil
}

// ListFiles lists a directory inside the live deployment container of appID.
func (d *Deployer) ListFiles(ctx context.Context, appID int64, dirPath string) ([]docker.ContainerFile, error) {
	id, err := d.live(ctx, appID)
	if err != nil {
		return nil, err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return nil, &failure{problem.DockerUnavailable, err}
	}
	return d.engine.ListFiles(ctx, id, dirPath)
}

// ReadFile reads a regular file from the live deployment container of appID.
func (d *Deployer) ReadFile(ctx context.Context, appID int64, filePath string, maxBytes int64) ([]byte, error) {
	id, err := d.live(ctx, appID)
	if err != nil {
		return nil, err
	}
	if err := d.engine.Ready(ctx); err != nil {
		return nil, &failure{problem.DockerUnavailable, err}
	}
	return d.engine.ReadFile(ctx, id, filePath, maxBytes)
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
	guard := d.appMaintenance(appID)
	guard.RLock()
	defer guard.RUnlock()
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

// Masker returns a function that redacts secret variable values unless logValues is "show".
func (d *Deployer) Masker(ctx context.Context, appID int64) func(string) string {
	if d == nil {
		return func(s string) string { return s }
	}
	cfg, err := d.store.VariableSettings(ctx, appID)
	if err != nil || cfg.LogValues == "show" {
		return func(s string) string { return s }
	}
	app, err := d.store.App(ctx, appID)
	if err != nil {
		return func(s string) string { return s }
	}
	vars, err := d.EffectiveVariables(ctx, appID, app.ProjectID)
	if err != nil || len(vars) == 0 {
		return func(s string) string { return s }
	}
	vals := make([]string, len(vars))
	for i, v := range vars {
		vals[i] = v.Value
	}
	secrets := prepareSecrets(vals)
	if len(secrets) == 0 {
		return func(s string) string { return s }
	}
	return func(s string) string { return maskSecrets(s, secrets) }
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
	if err != nil {
		return "", err
	}
	return d.Masker(ctx, appID)(escapes.ReplaceAllString(text, "")), nil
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
	case errors.Is(err, ErrCannotRollback):
		return problem.CannotRollback, true
	case errors.As(err, &known):
		return known.code, true
	}
	return "", false
}

func (d *Deployer) DomainURL(item store.Domain) string {
	if item.HTTP {
		return d.URL("http://" + item.Host)
	}
	return d.URL(item.Host)
}
