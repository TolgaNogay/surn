package deployer_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"surn/internal/deployer"
	"surn/internal/deployer/deploytest"
	"surn/internal/docker"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type bench struct {
	*testing.T
	dir    string
	st     *store.Store
	fake   *deploytest.Docker
	timing deployer.Timing
	d      *deployer.Deployer
	stop   func()
	env    int64
}

func newBench(t *testing.T) *bench {
	t.Parallel()
	b := &bench{T: t, dir: t.TempDir(), fake: &deploytest.Docker{}, stop: func() {},
		timing: deployer.Timing{BuildLimit: time.Minute, Health: 5 * time.Second, Interval: time.Millisecond, Drain: time.Millisecond}}
	st, err := store.Open(filepath.Join(b.dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	b.st = st
	t.Cleanup(func() { b.stop(); st.Close() })
	p, _ := st.CreateProject(t.Context(), "Blog", "")
	b.env = p.Environments[0].ID
	return b
}

// run starts the deployer, like a panel that was just started.
func (b *bench) run() {
	ctx, cancel := context.WithCancel(context.Background())
	b.d = deployer.New(b.st, b.fake, b.fake, b.dir, b.timing)
	done := make(chan struct{})
	go func() { b.d.Run(ctx); close(done) }()
	b.stop = func() { cancel(); <-done; b.stop = func() {} }
}

func (b *bench) app(name, domain string) int64 {
	b.Helper()
	a, err := b.st.CreateApp(b.Context(), b.env, project.App{Name: name, Repo: "https://github.com/ada/" + name, Branch: "main", Domain: domain, Port: 3000})
	if err != nil {
		b.Fatal(err)
	}
	return a.ID
}

func (b *bench) deploy(app int64) int64 {
	b.Helper()
	dep, err := b.d.Deploy(b.Context(), app)
	if err != nil {
		b.Fatal(err)
	}
	return dep.ID
}

func (b *bench) wait(what string, ok func() bool) {
	b.Helper()
	for deadline := time.Now().Add(5 * time.Second); !ok(); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			b.Fatalf("waited too long for %s; calls %v", what, b.fake.Calls())
		}
	}
}

func (b *bench) want(id int64, status store.Status, why problem.Code) {
	b.Helper()
	var dep store.Deployment
	b.wait(fmt.Sprintf("deployment %d to be %s", id, status), func() bool {
		dep, _ = b.st.Deployment(context.Background(), id)
		return dep.Status == status
	})
	if dep.Problem != why {
		b.Errorf("problem = %q, want %q", dep.Problem, why)
	}
}

func (b *bench) containers(ids ...int64) {
	b.Helper()
	b.wait(fmt.Sprintf("containers %v", ids), func() bool {
		found, _ := b.fake.Containers(context.Background())
		for _, id := range ids {
			if _, ok := found[id]; !ok {
				return false
			}
		}
		return len(found) == len(ids)
	})
}

func (b *bench) log(id int64) string {
	text, _, err := b.d.Log(id, 0)
	if err != nil {
		b.Error(err)
	}
	return text
}

func TestDeployGoesLive(t *testing.T) {
	b := newBench(t)
	b.run()
	id := b.deploy(b.app("web", "web.com"))
	b.want(id, store.Live, "")
	want := []string{"checkout https://github.com/ada/web main", "build 1", "start 1", "keep 1", "apply 1"}
	if got := b.fake.Calls(); !strings.Contains(fmt.Sprint(got), strings.Trim(fmt.Sprint(want), "[]")) {
		t.Errorf("calls = %v", got)
	}
	if got, want := b.fake.Routes(), (docker.Route{Domain: "web.com", Deployment: id, Project: 1, Port: 3000}); len(got) != 1 || got[0] != want {
		t.Errorf("routes = %+v", got)
	}
	dep, _ := b.st.Deployment(t.Context(), id)
	if dep.Commit != "0123456789abcdef" || dep.Message != "Fix it" {
		t.Errorf("%+v", dep)
	}
	b.wait("the log to end", func() bool { return strings.Contains(b.log(id), "==> Live\n") })
	if text := b.log(id); !strings.Contains(text, "\nbuild output\n") {
		t.Errorf("log = %q", text)
	}
	if left, _ := os.ReadDir(filepath.Join(b.dir, "work")); len(left) != 0 {
		t.Errorf("work directory holds %v", left)
	}
}

func TestSecondDeployReplacesTheFirst(t *testing.T) {
	b := newBench(t)
	b.run()
	app := b.app("web", "web.com")
	first := b.deploy(app)
	b.want(first, store.Live, "")
	second := b.deploy(app)
	b.want(second, store.Live, "")
	b.want(first, store.Superseded, "")
	b.containers(second)
	calls := b.fake.Calls()
	if switched, removed := slices.Index(calls, "keep 2")+1, slices.Index(calls, "remove 1"); calls[switched] != "apply 1" || switched > removed {
		t.Errorf("the old version was removed before the switch: %v", calls)
	}
}

// Whatever goes wrong with a new version, the old one stays online.
func TestFailuresKeepTheOldVersion(t *testing.T) {
	failAt := func(call string, err error) func(*deploytest.Docker) {
		return func(f *deploytest.Docker) {
			f.Hook = func(_ context.Context, c string) error {
				if strings.HasPrefix(c, call) {
					return err
				}
				return nil
			}
		}
	}
	broken := errors.New("broken")
	for name, tc := range map[string]struct {
		change func(*deploytest.Docker)
		why    problem.Code
		log    string
	}{
		"docker":     {failAt("ready", broken), problem.DockerUnavailable, "broken"},
		"checkout":   {failAt("checkout", broken), problem.DeployCheckout, "broken"},
		"branch":     {failAt("checkout", docker.ErrNoBranch), problem.DeployNoBranch, "branch"},
		"dockerfile": {failAt("build", docker.ErrNoDockerfile), problem.DeployNoDockerfile, "Dockerfile"},
		"build":      {failAt("build", broken), problem.DeployBuild, "broken"},
		"start":      {failAt("start", broken), problem.DeployStart, "broken"},
		"crash":      {func(f *deploytest.Docker) { f.Crash = true }, problem.DeployCrashed, "exit code 3\n==> Last"},
		"unhealthy":  {func(f *deploytest.Docker) { f.Status = 503 }, problem.DeployUnhealthy, "0.0.0.0, port 3000"},
		"port used":  {failAt("apply", docker.ErrPortInUse), problem.ProxyPortUsed, "already used"},
		"proxy":      {failAt("apply", broken), problem.ProxyFailed, "broken"},
	} {
		t.Run(name, func(t *testing.T) {
			b := newBench(t)
			b.timing.Health = 50 * time.Millisecond
			b.run()
			app := b.app("web", "web.com")
			first := b.deploy(app)
			b.want(first, store.Live, "")
			b.wait("the first one to finish", func() bool { return strings.Contains(b.log(first), "==> Live") })
			b.stop()
			tc.change(b.fake)
			b.run()
			second := b.deploy(app)
			b.want(second, store.Failed, tc.why)
			b.want(first, store.Live, "")
			b.containers(first)
			if routes := b.fake.Routes(); len(routes) != 1 || routes[0].Deployment != first {
				t.Errorf("routes = %+v", routes)
			}
			text := b.log(second)
			for _, part := range strings.Split(tc.log, "\n==> Last") {
				if !strings.Contains(text, part) {
					t.Errorf("log = %q", text)
				}
			}
			if (name == "crash" || name == "unhealthy") && !strings.Contains(text, "app output") {
				t.Errorf("the output of the app is missing: %q", text)
			}
		})
	}
}

func TestAnAnswerBelow500IsHealthy(t *testing.T) {
	b := newBench(t)
	b.fake.Status = 404
	b.run()
	b.want(b.deploy(b.app("web", "")), store.Live, "")
}

// blockBuild makes builds wait until they are cancelled.
func (b *bench) blockBuild() (started chan string) {
	started = make(chan string, 10)
	b.fake.SetHook(func(ctx context.Context, call string) error {
		if !strings.HasPrefix(call, "build") {
			return nil
		}
		started <- call
		<-ctx.Done()
		return context.Cause(ctx)
	})
	return started
}

func TestCancel(t *testing.T) {
	b := newBench(t)
	started := b.blockBuild()
	b.run()
	running, waiting := b.deploy(b.app("web", "")), b.deploy(b.app("api", ""))
	<-started
	if err := b.d.Cancel(t.Context(), waiting); err != nil {
		t.Fatal(err)
	}
	b.want(waiting, store.Cancelled, "")
	if err := b.d.Cancel(t.Context(), running); err != nil {
		t.Fatal(err)
	}
	b.want(running, store.Cancelled, "")
	b.wait("the job to end", func() bool { return b.d.Cancel(t.Context(), running) != nil })
	if err := b.d.Cancel(t.Context(), running); !errors.Is(err, deployer.ErrNotActive) {
		t.Errorf("err = %v", err)
	}
}

func TestStoppingThePanelInterrupts(t *testing.T) {
	b := newBench(t)
	started := b.blockBuild()
	b.run()
	app := b.app("web", "")
	id := b.deploy(app)
	<-started
	waiting := b.deploy(b.app("api", ""))
	b.stop()
	b.want(id, store.Failed, problem.DeployInterrupted)
	b.fake.SetHook(nil)
	b.run() // goes on with what was waiting
	b.want(waiting, store.Live, "")
}

func TestStartRepairsAfterACrash(t *testing.T) {
	b := newBench(t)
	b.run()
	app := b.app("web", "web.com")
	live := b.deploy(app)
	b.want(live, store.Live, "")
	b.containers(live)
	b.stop()
	// The panel was killed while the next version was starting.
	half, _ := b.st.CreateDeployment(t.Context(), app)
	b.st.ClaimDeployment(t.Context())
	b.st.SetStatus(t.Context(), half.ID, store.Starting)
	b.fake.Start(t.Context(), docker.Spec{Deployment: half.ID})
	b.fake.Apply(t.Context(), []docker.Route{{Domain: "web.com", Deployment: half.ID}})

	b.run()
	b.want(half.ID, store.Failed, problem.DeployInterrupted)
	b.containers(live)
	if routes := b.fake.Routes(); len(routes) != 1 || routes[0].Deployment != live {
		t.Errorf("routes = %+v", routes)
	}
}

func TestNothingIsRemovedWhenTheProxyFails(t *testing.T) {
	b := newBench(t)
	b.run()
	b.want(b.deploy(b.app("web", "web.com")), store.Live, "")
	b.containers(1)
	b.stop()
	b.fake.Start(t.Context(), docker.Spec{Deployment: 99})
	b.fake.SetHook(func(_ context.Context, call string) error {
		if strings.HasPrefix(call, "apply") {
			return errors.New("broken")
		}
		return nil
	})
	b.run()
	if err := b.d.Sync(t.Context()); err == nil {
		t.Error("no error")
	}
	b.containers(1, 99)
}

func TestRemoveApp(t *testing.T) {
	b := newBench(t)
	b.run()
	web, api := b.app("web", "web.com"), b.app("api", "api.com")
	first, second := b.deploy(web), b.deploy(api)
	b.want(second, store.Live, "")
	b.containers(first, second)
	b.wait("the log to end", func() bool { return strings.Contains(b.log(second), "==> Live") })
	started := b.blockBuild()
	running := b.deploy(web)
	<-started
	if err := b.d.RemoveApp(t.Context(), web); err != nil {
		t.Fatal(err)
	}
	b.containers(second)
	if routes := b.fake.Routes(); len(routes) != 1 || routes[0].Domain != "api.com" {
		t.Errorf("routes = %+v", routes)
	}
	if text := b.log(first); text != "" {
		t.Errorf("log is still there: %q", text)
	}
	if _, err := b.st.Deployment(t.Context(), running); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("err = %v", err)
	}
	if err := b.d.RemoveApp(t.Context(), web); !errors.Is(err, store.ErrNotFound) {
		t.Errorf("twice: %v", err)
	}
}

func TestStopAndResume(t *testing.T) {
	b := newBench(t)
	b.run()
	app := b.app("web", "")
	if err := b.d.Stop(t.Context(), app); !errors.Is(err, deployer.ErrNotDeployed) {
		t.Errorf("before the first deployment: %v", err)
	}
	id := b.deploy(app)
	b.want(id, store.Live, "")
	if err := b.d.Stop(t.Context(), app); err != nil {
		t.Fatal(err)
	}
	if running, _ := b.d.Running(t.Context()); running[id] {
		t.Error("still runs")
	}
	if err := b.d.Resume(t.Context(), app); err != nil {
		t.Fatal(err)
	}
	if running, _ := b.d.Running(t.Context()); !running[id] {
		t.Error("does not run")
	}
	if text, err := b.d.AppLog(t.Context(), app); err != nil || text != "app output\n" {
		t.Errorf("%q, %v", text, err)
	}
}

func TestNoDockerNeededBeforeTheFirstDeployment(t *testing.T) {
	b := newBench(t)
	b.fake.SetHook(func(_ context.Context, call string) error { t.Errorf("asked for %s", call); return nil })
	b.run()
	if err := b.d.Sync(t.Context()); err != nil {
		t.Error(err)
	}
}

func TestRollbackGoesLive(t *testing.T) {
	b := newBench(t)
	b.run()
	app := b.app("web", "web.com")
	first := b.deploy(app)
	b.want(first, store.Live, "")
	second := b.deploy(app)
	b.want(second, store.Live, "")
	b.want(first, store.Superseded, "")

	rolled, err := b.d.Rollback(t.Context(), app, first)
	if err != nil {
		t.Fatalf("Rollback: %v", err)
	}
	if rolled.RollbackFrom != first {
		t.Fatalf("RollbackFrom = %d, want %d", rolled.RollbackFrom, first)
	}
	b.want(rolled.ID, store.Live, "")
	b.want(second, store.Superseded, "")
	b.containers(rolled.ID)
	calls := b.fake.Calls()
	if !slices.Contains(calls, "checkout-commit https://github.com/ada/web 0123456789abcdef") {
		t.Errorf("expected checkout-commit in calls: %v", calls)
	}
}

func TestWebhookLifecycle(t *testing.T) {
	b := newBench(t)
	b.run()
	app := b.app("web", "web.com")

	w, err := b.d.Webhook(t.Context(), app)
	if err != nil || w.Enabled || w.Token == "" {
		t.Fatalf("Webhook = %+v, err = %v", w, err)
	}
	sec, err := b.d.WebhookSecret(t.Context(), app)
	if err != nil || len(sec) != 48 {
		t.Fatalf("WebhookSecret = %q, err = %v", sec, err)
	}
	updated, err := b.d.UpdateWebhook(t.Context(), app, true, "release/*")
	if err != nil || !updated.Enabled || updated.Branch != "release/*" {
		t.Fatalf("UpdateWebhook = %+v, err = %v", updated, err)
	}
	rotated, newSec, err := b.d.RotateWebhook(t.Context(), app, true, true)
	if err != nil || rotated.Token == w.Token || newSec == sec {
		t.Fatalf("RotateWebhook failed: %+v %q", rotated, newSec)
	}
}
