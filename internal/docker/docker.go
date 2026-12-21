// Package docker builds and runs apps with the docker and git programs.
package docker

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"surn/internal/command"
)

var (
	ErrUnavailable  = errors.New("docker is not running")
	ErrNoBranch     = errors.New("no such branch in the repository")
	ErrNoDockerfile = errors.New("no Dockerfile in the repository")
)

const (
	instanceLabel   = "surn.instance"
	deploymentLabel = "surn.deployment"
)

// Docker handles what belongs to one panel: everything carries its prefix and label.
type Docker struct {
	Prefix string
	// GitProtocols is what git may use, "https" outside of tests.
	GitProtocols string
}

func New(instance string) *Docker { return &Docker{Prefix: "surn-" + instance, GitProtocols: "https"} }

func (d *Docker) run(ctx context.Context, log io.Writer, args ...string) (string, error) {
	return command.Run(ctx, log, dockerEnv(), "docker", args...)
}

// dockerEnv leaves out the settings of the panel.
func dockerEnv() []string {
	return slices.DeleteFunc(os.Environ(), func(v string) bool { return strings.HasPrefix(v, "SURN_") })
}

func (d *Docker) Ready(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if _, err := d.run(ctx, nil, "version", "--format", "{{.Server.Version}}"); err != nil {
		return fmt.Errorf("%w: %v", ErrUnavailable, err)
	}
	return nil
}

func (d *Docker) container(deployment int64) string {
	return fmt.Sprintf("%s-%d", d.Prefix, deployment)
}
func (d *Docker) image(deployment int64) string { return fmt.Sprintf("%s:%d", d.Prefix, deployment) }
func (d *Docker) network(project int64) string {
	return fmt.Sprintf("%s-project-%d", d.Prefix, project)
}
func (d *Docker) labels(deployment int64) []string {
	return []string{"--label", instanceLabel + "=" + d.Prefix, "--label", fmt.Sprintf("%s=%d", deploymentLabel, deployment)}
}

// BuildOpts configures variables passed while building an image.
type BuildOpts struct {
	Env        map[string]string
	UseSecrets bool
}

func (d *Docker) Build(ctx context.Context, dir string, deployment int64, opts BuildOpts, log io.Writer) error {
	file := filepath.Join(dir, "Dockerfile")
	// A link could point at a file of the server.
	info, err := os.Lstat(file)
	switch {
	case err == nil:
		if !info.Mode().IsRegular() {
			return ErrNoDockerfile
		}
	case errors.Is(err, os.ErrNotExist):
		kind, generated, detErr := detectDockerfile(dir, opts)
		if detErr != nil {
			return detErr
		}
		tmp, tmpErr := os.CreateTemp("", "surn-Dockerfile-*")
		if tmpErr != nil {
			return tmpErr
		}
		file = tmp.Name()
		defer os.Remove(file)
		if _, wErr := tmp.WriteString(generated); wErr != nil {
			tmp.Close()
			return wErr
		}
		if cErr := tmp.Close(); cErr != nil {
			return cErr
		}
		if log != nil {
			fmt.Fprintf(log, "==> No Dockerfile found; detected %s, generating build plan\n", kind)
		}
	default:
		return ErrNoDockerfile
	}
	args := append([]string{"build", "--progress=plain", "--provenance=false", "--tag", d.image(deployment), "--file", file}, d.labels(deployment)...)
	env := dockerEnv()
	if len(opts.Env) > 0 {
		if opts.UseSecrets {
			secretDir, err := os.MkdirTemp("", "surn-secrets-*")
			if err != nil {
				return err
			}
			defer os.RemoveAll(secretDir)
			if err := os.Chmod(secretDir, 0o700); err != nil {
				return err
			}
			for _, name := range slices.Sorted(maps.Keys(opts.Env)) {
				path := filepath.Join(secretDir, name)
				if err := os.WriteFile(path, []byte(opts.Env[name]), 0o600); err != nil {
					return err
				}
				args = append(args, "--secret", fmt.Sprintf("id=%s,src=%s", name, path))
			}
		} else {
			for _, name := range slices.Sorted(maps.Keys(opts.Env)) {
				value := opts.Env[name]
				if ownVariable.MatchString(name) {
					args = append(args, "--build-arg", name+"="+value)
				} else {
					env = append(env, name+"="+value)
					args = append(args, "--build-arg", name)
				}
			}
		}
	}
	_, err = command.Run(ctx, log, env, "docker", append(args, dir)...)
	return err
}

// PullImage tags a cached upstream image immediately, pulling it only when missing locally.
func (d *Docker) PullImage(ctx context.Context, image string, deployment int64, log io.Writer) error {
	if _, err := d.run(ctx, nil, "image", "inspect", image); err != nil {
		if _, pullErr := d.run(ctx, log, "pull", image); pullErr != nil {
			return pullErr
		}
	} else if log != nil {
		fmt.Fprintf(log, "Using cached image %s\n", image)
	}
	_, err := d.run(ctx, log, "tag", image, d.image(deployment))
	return err
}

func (d *Docker) volume(id int64) string {
	return fmt.Sprintf("%s-vol-%d", d.Prefix, id)
}

// Mount maps a managed Docker volume into an app container.
type Mount struct {
	ID     int64
	Target string
}

type Spec struct {
	Deployment, Project, App int64
	Port                     int
	Alias                    string // a name for the other apps of the project
	Env                      map[string]string
	Mounts                   []Mount
	MemoryMB                 int
	CPUs                     float64
	PidsLimit                int
	Command                  []string
	ExtraCaps                []string
	Sysctls                  []string
	ExtraPorts               []string
	ExtraBinds               []string
}

// Start runs the image of a deployment. It is not restarted after a crash until
// KeepRunning, so that a broken version shows itself at once.
func (d *Docker) Start(ctx context.Context, s Spec) error {
	network := d.network(s.Project)
	if err := d.ensureNetwork(ctx, network); err != nil {
		return err
	}
	mem := "1g"
	if s.MemoryMB > 0 {
		mem = fmt.Sprintf("%dm", s.MemoryMB)
	}
	pids := 512
	if s.PidsLimit > 0 {
		pids = s.PidsLimit
	}
	args := append([]string{"run", "--detach", "--name", d.container(s.Deployment), "--network", network, "--network-alias", s.Alias,
		"--env-file", "/dev/stdin",
		"--env", fmt.Sprintf("PORT=%d", s.Port),
		// For the health check. Visitors come through Caddy.
		"--publish", fmt.Sprintf("127.0.0.1::%d", s.Port),
		"--log-driver", "json-file", "--log-opt", "max-size=10m", "--log-opt", "max-file=3",
		"--init",
		// A broken or hijacked app must not take the server with it.
		"--security-opt", "no-new-privileges", "--cap-drop", "ALL",
		"--memory", mem, "--memory-swap", mem, "--pids-limit", strconv.Itoa(pids),
	}, d.labels(s.Deployment)...)
	if s.CPUs > 0 {
		args = append(args, "--cpus", strconv.FormatFloat(s.CPUs, 'f', -1, 64))
	}
	for _, m := range s.Mounts {
		vol := d.volume(m.ID)
		if err := d.ensureVolume(ctx, vol, s.App); err != nil {
			return err
		}
		args = append(args, "--mount", fmt.Sprintf("type=volume,src=%s,dst=%s", vol, m.Target))
	}
	for _, b := range s.ExtraBinds {
		args = append(args, "--volume", b)
	}
	for _, p := range s.ExtraPorts {
		args = append(args, "--publish", p)
	}
	// What common images need to prepare their files and then leave root.
	for _, capability := range []string{"CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "NET_BIND_SERVICE", "SETGID", "SETUID"} {
		args = append(args, "--cap-add", capability)
	}
	for _, capability := range s.ExtraCaps {
		args = append(args, "--cap-add", capability)
	}
	for _, sysctl := range s.Sysctls {
		args = append(args, "--sysctl", sysctl)
	}
	lines, env, flags := passEnv(s.Env)
	fullArgs := append(append(args, flags...), d.image(s.Deployment))
	if len(s.Command) > 0 {
		fullArgs = append(fullArgs, s.Command...)
	}
	_, err := command.RunInput(ctx, lines, nil, append(dockerEnv(), env...), "docker", fullArgs...)
	return err
}

func (d *Docker) ensureVolume(ctx context.Context, name string, appID int64) error {
	if _, err := d.run(ctx, nil, "volume", "inspect", name); err == nil {
		return nil
	}
	_, err := d.run(ctx, nil, "volume", "create", "--label", instanceLabel+"="+d.Prefix, "--label", fmt.Sprintf("surn.app=%d", appID), name)
	return err
}

func (d *Docker) RemoveVolume(ctx context.Context, volumeID int64) error {
	_, err := d.run(ctx, nil, "volume", "rm", "--force", d.volume(volumeID))
	return err
}

// passEnv hands variables to "docker run" so that their values do not show up in the list
// of processes. Docker reads them as lines, which leaves out values of more than one line.
// Those go through the environment of the docker program, unless they would change how it works.
func passEnv(values map[string]string) (lines string, env, flags []string) {
	for _, name := range slices.Sorted(maps.Keys(values)) {
		value := values[name]
		switch {
		case !strings.Contains(value, "\n"):
			lines += name + "=" + value + "\n"
		case !ownVariable.MatchString(name):
			env = append(env, name+"="+value)
			flags = append(flags, "--env", name)
		default:
			flags = append(flags, "--env", name+"="+value)
		}
	}
	return lines, env, flags
}

var ownVariable = regexp.MustCompile(`(?i)^(PATH|HOME|TMPDIR|GODEBUG|(DOCKER|LD|DYLD|BUILDKIT|BUILDX|COMPOSE|OTEL)_.*|.*_PROXY)$`)

func (d *Docker) ensureNetwork(ctx context.Context, name string) error {
	if _, err := d.run(ctx, nil, "network", "inspect", name); err == nil {
		return nil
	}
	_, err := d.run(ctx, nil, "network", "create", "--label", instanceLabel+"="+d.Prefix, name)
	return err
}

type State struct {
	Running  bool
	ExitCode int
	HostPort string // where this machine reaches the app
}

func (d *Docker) State(ctx context.Context, deployment int64) (State, error) {
	out, err := d.run(ctx, nil, "inspect", "--format", `{"State":{{json .State}},"Ports":{{json .NetworkSettings.Ports}}}`, d.container(deployment))
	if err != nil {
		return State{}, err
	}
	var in struct {
		State struct {
			Running  bool
			ExitCode int
		}
		Ports map[string][]struct{ HostIp, HostPort string }
	}
	if err := json.Unmarshal([]byte(out), &in); err != nil {
		return State{}, err
	}
	s := State{Running: in.State.Running, ExitCode: in.State.ExitCode}
	for _, bindings := range in.Ports {
		for _, b := range bindings {
			if b.HostIp == "127.0.0.1" {
				s.HostPort = b.HostPort
			}
		}
	}
	return s, nil
}

var probeClient = &http.Client{
	Timeout:       5 * time.Second,
	Transport:     &http.Transport{DisableKeepAlives: true}, // also ignores HTTP_PROXY
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

// Probe asks the app for healthPath and returns the HTTP status.
func (d *Docker) Probe(ctx context.Context, hostPort, domain, healthPath string) (int, error) {
	if healthPath == "" || !strings.HasPrefix(healthPath, "/") {
		healthPath = "/"
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+hostPort+healthPath, nil)
	if err != nil {
		return 0, err
	}
	if domain != "" {
		req.Host = domain
	}
	res, err := probeClient.Do(req)
	if err != nil {
		return 0, err
	}
	res.Body.Close()
	return res.StatusCode, nil
}

// ProbeTCP verifies that a TCP-only service or database accepts connections on 127.0.0.1:hostPort.
func (d *Docker) ProbeTCP(ctx context.Context, hostPort string) error {
	var dialer net.Dialer
	dialCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	conn, err := dialer.DialContext(dialCtx, "tcp", "127.0.0.1:"+hostPort)
	if err != nil {
		return err
	}
	return conn.Close()
}

func (d *Docker) KeepRunning(ctx context.Context, deployment int64) error {
	_, err := d.run(ctx, nil, "update", "--restart", "unless-stopped", d.container(deployment))
	return err
}

// Logs returns the last lines that the app printed.
func (d *Docker) Logs(ctx context.Context, deployment int64, lines int) (string, error) {
	var log strings.Builder // docker keeps the two streams apart, people want them together
	_, err := d.run(ctx, &log, "logs", "--tail", strconv.Itoa(lines), d.container(deployment))
	return log.String(), err
}

func (d *Docker) Stop(ctx context.Context, deployment int64) error {
	_, err := d.run(ctx, nil, "stop", "--time", "10", d.container(deployment))
	return err
}

func (d *Docker) Resume(ctx context.Context, deployment int64) error {
	_, err := d.run(ctx, nil, "start", d.container(deployment))
	return err
}

// Containers returns the deployments that have a container, and whether each one runs.
func (d *Docker) Containers(ctx context.Context) (map[int64]bool, error) {
	out, err := d.run(ctx, nil, "ps", "--all", "--filter", "label="+instanceLabel+"="+d.Prefix, "--filter", "label="+deploymentLabel,
		"--format", `{{.Label "`+deploymentLabel+`"}} {{.State}}`)
	if err != nil {
		return nil, err
	}
	found := map[int64]bool{}
	for line := range strings.Lines(out) {
		id, state, _ := strings.Cut(strings.TrimSpace(line), " ")
		if n, err := strconv.ParseInt(id, 10, 64); err == nil {
			found[n] = state == "running"
		}
	}
	return found, nil
}

// Remove stops and deletes the container of a deployment. A missing one is fine.
func (d *Docker) Remove(ctx context.Context, deployment int64) error {
	found, err := d.Containers(ctx)
	if err != nil {
		return err
	}
	running, exists := found[deployment]
	if !exists {
		return nil
	}
	if running {
		if err := d.Stop(ctx, deployment); err != nil {
			return err
		}
	}
	_, err = d.run(ctx, nil, "rm", "--force", "--volumes", d.container(deployment))
	return err
}

// Clean deletes images that keep does not want, and networks that nothing uses.
func (d *Docker) Clean(ctx context.Context, keep func(deployment int64) bool) error {
	mine := "label=" + instanceLabel + "=" + d.Prefix
	out, err := d.run(ctx, nil, "images", "--filter", mine, "--format", "{{.Repository}}:{{.Tag}}")
	if err != nil {
		return err
	}
	for name := range strings.Lines(out) {
		name = strings.TrimSpace(name)
		id, err := strconv.ParseInt(strings.TrimPrefix(name, d.Prefix+":"), 10, 64)
		if err != nil || keep(id) {
			continue
		}
		if _, err := d.run(ctx, nil, "rmi", name); err != nil {
			return err
		}
	}
	_, err = d.run(ctx, nil, "network", "prune", "--force", "--filter", mine)
	return err
}
