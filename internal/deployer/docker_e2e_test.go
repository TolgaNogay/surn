//go:build e2e

// These tests need Docker. Each one uses its own names and ports, and cleans up.
package deployer_test

import (
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"surn/internal/deployer"
	"surn/internal/docker"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type site struct {
	*testing.T
	st     *store.Store
	d      *deployer.Deployer
	repo   string
	caddy  *docker.Caddy
	prefix string
}

func sh(t *testing.T, name string, args ...string) string {
	t.Helper()
	out, err := exec.Command(name, args...).CombinedOutput()
	if err != nil {
		t.Fatalf("%s %v: %s", name, args, out)
	}
	return strings.TrimSpace(string(out))
}

func freePort(t *testing.T) int {
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

// The smallest web server: it answers every request with the version.
const dockerfile = "FROM busybox:latest\nRUN mkdir /www && echo %s > /www/index.html && cp /www/index.html /www/404.html\n" +
	"CMD [\"sh\", \"-c\", \"exec httpd -f -p $PORT -h /www\"]\n"

func newSite(t *testing.T) *site {
	t.Parallel()
	log.SetOutput(io.Discard)
	dir := t.TempDir()
	dir, _ = filepath.EvalSymlinks(dir) // /var is a link on a Mac
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	id, _ := st.InstanceID(t.Context())
	engine := docker.New("test-" + id)
	engine.GitProtocols = "file"
	caddy := &docker.Caddy{Docker: engine, Dir: filepath.Join(dir, "caddy"), BindIP: "127.0.0.1", HTTPPort: freePort(t), HTTPSPort: freePort(t)}
	s := &site{T: t, st: st, caddy: caddy, prefix: engine.Prefix, repo: filepath.Join(t.TempDir(), "repo")}
	s.d = deployer.New(st, engine, caddy, dir, deployer.Timing{BuildLimit: time.Minute, Health: 8 * time.Second, Interval: 200 * time.Millisecond, Drain: time.Second})
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { s.d.Run(ctx); close(done) }()
	t.Cleanup(func() {
		cancel()
		<-done
		st.Close()
		script := `docker ps -aq --filter name=^$0- | xargs docker rm -fv; docker images -q "$0" | xargs docker rmi -f
			docker volume rm $0-caddy-data $0-caddy-config; docker network ls -q --filter name=^$0- | xargs docker network rm`
		exec.Command("sh", "-c", script, s.prefix).Run()
	})
	os.Mkdir(s.repo, 0o755)
	sh(t, "git", "-C", s.repo, "init", "-q", "-b", "main")
	return s
}

func (s *site) commit(dockerfile string) {
	s.Helper()
	os.WriteFile(filepath.Join(s.repo, "Dockerfile"), []byte(dockerfile), 0o644)
	sh(s.T, "git", "-C", s.repo, "add", "-A")
	sh(s.T, "git", "-C", s.repo, "-c", "user.name=Ada", "-c", "user.email=ada@example.com", "-c", "commit.gpgsign=false", "commit", "-qm", "change")
}

// app makes one app in its own project.
func (s *site) app(name, domain string) store.App {
	s.Helper()
	p, err := s.st.CreateProject(s.Context(), name, "")
	if err != nil {
		s.Fatal(err)
	}
	a, err := s.st.CreateApp(s.Context(), p.Environments[0].ID, project.App{Name: name, Repo: "file://" + s.repo, Branch: "main", Domain: domain, Port: 3000})
	if err != nil {
		s.Fatal(err)
	}
	return a
}

func (s *site) deploy(app store.App, want store.Status, why problem.Code) int64 {
	s.Helper()
	dep, err := s.d.Deploy(s.Context(), app.ID)
	if err != nil {
		s.Fatal(err)
	}
	for deadline := time.Now().Add(50 * time.Second); ; time.Sleep(50 * time.Millisecond) {
		dep, _ = s.st.Deployment(s.Context(), dep.ID)
		if dep.FinishedAt != 0 {
			break
		}
		if time.Now().After(deadline) {
			s.Fatalf("still %s", dep.Status)
		}
	}
	if dep.Status != want || dep.Problem != why {
		text, _, _ := s.d.Log(dep.ID, 0)
		s.Fatalf("%s %s, want %s %s\n%s", dep.Status, dep.Problem, want, why, text)
	}
	return dep.ID
}

func (s *site) get(domain string) (string, error) {
	req, _ := http.NewRequest("GET", fmt.Sprintf("http://127.0.0.1:%d/", s.caddy.HTTPPort), nil)
	req.Host = domain
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	return fmt.Sprint(res.StatusCode, " ", strings.TrimSpace(string(body))), err
}

func (s *site) wantSite(domain, want string) {
	s.Helper()
	if got, err := s.get(domain); got != want || err != nil {
		s.Errorf("%s = %q, %v, want %q", domain, got, err, want)
	}
}

func (s *site) wantContainers(ids ...int64) {
	s.Helper()
	want := []string{s.prefix + "-caddy"}
	for _, id := range ids {
		want = append(want, fmt.Sprintf("%s-%d", s.prefix, id))
	}
	slices.Sort(want)
	var got []string
	for range 100 {
		got = strings.Fields(sh(s.T, "docker", "ps", "-a", "--filter", "name=^"+s.prefix+"-", "--format", "{{.Names}}"))
		if slices.Sort(got); slices.Equal(got, want) {
			return
		}
		time.Sleep(200 * time.Millisecond)
	}
	s.Errorf("containers = %v, want %v", got, want)
}

// Visitors must not notice a deployment, also not a broken one.
func TestRealDeployWithoutDowntime(t *testing.T) {
	s := newSite(t)
	s.commit(fmt.Sprintf(dockerfile, "v1"))
	web := s.app("web", "web.localhost")
	first := s.deploy(web, store.Live, "")
	s.wantSite("web.localhost", "200 v1")

	stop, seen := make(chan struct{}), make(chan map[string]int)
	go func() {
		answers := map[string]int{}
		for {
			select {
			case <-stop:
				seen <- answers
				return
			case <-time.After(10 * time.Millisecond):
				got, err := s.get("web.localhost")
				if err != nil {
					got = err.Error()
				}
				answers[got]++
			}
		}
	}()
	s.commit(fmt.Sprintf(dockerfile, "v2"))
	second := s.deploy(web, store.Live, "")
	s.wantContainers(second)
	s.commit("FROM busybox:latest\nRUN echo oh no && false\n")
	broken := s.deploy(web, store.Failed, problem.DeployBuild)
	s.commit("FROM busybox:latest\nCMD echo goodbye; exit 4\n")
	crashed := s.deploy(web, store.Failed, problem.DeployCrashed)
	close(stop)
	answers := <-seen
	if len(answers) != 2 || answers["200 v1"] == 0 || answers["200 v2"] == 0 {
		t.Errorf("visitors saw %v", answers)
	}
	s.wantSite("web.localhost", "200 v2")
	s.wantContainers(second)
	if text, _, _ := s.d.Log(broken, 0); !strings.Contains(text, "oh no") {
		t.Errorf("build log = %s", text)
	}
	if text, _, _ := s.d.Log(crashed, 0); !strings.Contains(text, "goodbye") || !strings.Contains(text, "exit code 4") {
		t.Errorf("crash log = %s", text)
	}
	images := sh(t, "docker", "images", "--format", "{{.Tag}}", s.prefix)
	if images != fmt.Sprint(second) {
		t.Errorf("images = %q, want only %d; first was %d", images, second, first)
	}
	if err := s.d.RemoveApp(t.Context(), web.ID); err != nil {
		t.Fatal(err)
	}
	s.wantContainers()
	if left := sh(t, "docker", "network", "ls", "-q", "--filter", "name=^"+s.prefix+"-project-"); left != "" {
		t.Errorf("networks are left: %s", left)
	}
}

func TestRealProjectsAreApart(t *testing.T) {
	s := newSite(t)
	s.commit(fmt.Sprintf(dockerfile, "v1"))
	a, b := s.app("a", "a.localhost"), s.app("b", "")
	first, second := s.deploy(a, store.Live, ""), s.deploy(b, store.Live, "")
	s.wantSite("a.localhost", "200 v1")
	container := func(id int64) string { return fmt.Sprintf("%s-%d", s.prefix, id) }
	address := sh(t, "docker", "inspect", "--format", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", container(second))
	// The same request from inside its own network works, so it is the network that refuses.
	fetch := "wget -q -T 2 -O - http://" + address + ":3000/"
	if got := sh(t, "docker", "exec", container(second), "sh", "-c", fetch); got != "v1" {
		t.Errorf("own project: %q", got)
	}
	if out, err := exec.Command("docker", "exec", container(first), "sh", "-c", fetch).CombinedOutput(); err == nil {
		// OrbStack lets all networks of a Mac talk to each other. Docker on a server does not.
		if sh(t, "docker", "info", "--format", "{{.OperatingSystem}}") != "OrbStack" {
			t.Errorf("another project answered: %s", out)
		}
	}
	// Caddy can be changed only from inside its own container.
	admin := fmt.Sprintf("wget -q -T 2 -O - http://%s-caddy:2019/config/", s.prefix)
	if out, err := exec.Command("docker", "exec", container(first), "sh", "-c", admin).CombinedOutput(); err == nil {
		t.Errorf("an app reads the settings of Caddy: %s", out)
	}
	limits := sh(t, "docker", "inspect", "--format", "{{.HostConfig.Privileged}} {{.HostConfig.CapDrop}} {{.HostConfig.SecurityOpt}} {{.HostConfig.Memory}} {{.HostConfig.PidsLimit}} {{len .Mounts}} {{.HostConfig.RestartPolicy.Name}}", container(first))
	if limits != "false [ALL] [no-new-privileges] 1073741824 512 0 unless-stopped" {
		t.Errorf("limits = %s", limits)
	}
	if err := s.d.Stop(t.Context(), a.ID); err != nil {
		t.Fatal(err)
	}
	s.wantSite("a.localhost", "502 ")
	if err := s.d.Resume(t.Context(), a.ID); err != nil {
		t.Fatal(err)
	}
	time.Sleep(500 * time.Millisecond)
	s.wantSite("a.localhost", "200 v1")
}

func TestRealVariablesAndAlias(t *testing.T) {
	s := newSite(t)
	s.commit(fmt.Sprintf(dockerfile, "v1"))
	web := s.app("web", "")
	want := map[string]string{"PLAIN": " a=b #c $HOME \"q\" 'ş' ", "EMPTY": "", "KEY": "line 1\nline 2 $X\n", "DOCKER_HOST": "tcp://x", "PATH_2": "x", "HOME": "a\nb"}
	var list []project.Variable
	for name, value := range want {
		list = append(list, project.Variable{Name: name, Value: value})
	}
	if err := s.d.SetVariables(t.Context(), web.ID, list); err != nil {
		t.Fatal(err)
	}
	container := fmt.Sprintf("%s-%d", s.prefix, s.deploy(web, store.Live, ""))
	for name, value := range want {
		out, err := exec.Command("docker", "exec", container, "sh", "-c", `printf %s "$`+name+`"`).Output()
		if err != nil || string(out) != value {
			t.Errorf("%s = %q, %v, want %q", name, out, err, value)
		}
	}
	if got := sh(t, "docker", "exec", container, "sh", "-c", "echo $PORT; wget -q -O - http://web.production:3000/"); got != "3000\nv1" {
		t.Errorf("by its alias: %q", got)
	}
}

func TestRealPortsInUse(t *testing.T) {
	s := newSite(t)
	l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", s.caddy.HTTPPort))
	if err != nil {
		t.Fatal(err)
	}
	s.commit(fmt.Sprintf(dockerfile, "v1"))
	web := s.app("web", "web.localhost")
	s.deploy(web, store.Failed, problem.ProxyPortUsed)
	l.Close()
	s.deploy(web, store.Live, "")
	s.wantSite("web.localhost", "200 v1")
}
