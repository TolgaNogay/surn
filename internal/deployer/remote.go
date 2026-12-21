package deployer

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/command"
	"surn/internal/docker"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (d *Deployer) deployRemote(ctx context.Context, dep store.Deployment, app store.App, vars []project.AppVariable, out *logFile) (int64, error) {
	srv, err := d.store.RemoteServer(ctx, app.ServerID)
	if err != nil {
		return 0, &failure{problem.DockerUnavailable, fmt.Errorf("remote server #%d not found: %w", app.ServerID, err)}
	}
	addrBytes, err := auth.Unseal(d.dataDir, fmt.Sprintf("remote-server:%d:address", srv.ID), srv.SealedAddress)
	if err != nil {
		return 0, &failure{problem.DockerUnavailable, err}
	}
	addr := strings.TrimSpace(string(addrBytes))
	if addr == "" {
		return 0, &failure{problem.DockerUnavailable, fmt.Errorf("remote server %s has no address", srv.Name)}
	}

	out.step("Deploying to remote server %s (%s)", srv.Name, addr)

	var envLines strings.Builder
	for _, v := range vars {
		if v.Runtime {
			envLines.WriteString(v.Name)
			envLines.WriteByte('=')
			envLines.WriteString(strings.ReplaceAll(v.Value, "\n", "\\n"))
			envLines.WriteByte('\n')
		}
	}
	envB64 := base64.StdEncoding.EncodeToString([]byte(envLines.String()))

	appDir := fmt.Sprintf("/opt/surn/apps/%d", app.ID)
	containerName := fmt.Sprintf("surn-app-%d", app.ID)
	port := app.Port
	if port <= 0 {
		port = 3000
	}

	var script strings.Builder
	script.WriteString("set -eu\n")
	script.WriteString("command -v docker >/dev/null 2>&1 || { echo 'Docker is not installed on remote server' >&2; exit 1; }\n")
	script.WriteString(fmt.Sprintf("mkdir -p %s && cd %s\n", appDir, appDir))
	script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > .env\n", envB64))

	switch app.SourceType {
	case "image":
		script.WriteString(fmt.Sprintf("docker pull %q\n", app.Image))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file .env -p %d:%d %q\n",
			containerName, port, port, app.Image))
	case "compose":
		composeB64 := base64.StdEncoding.EncodeToString([]byte(app.ComposeYAML))
		script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > compose.yaml\n", composeB64))
		script.WriteString(fmt.Sprintf("docker compose -p %s up -d --remove-orphans\n", containerName))
	case "dockerfile":
		dfB64 := base64.StdEncoding.EncodeToString([]byte(app.ComposeYAML))
		imgTag := fmt.Sprintf("%s:%d", containerName, dep.ID)
		script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > Dockerfile\n", dfB64))
		script.WriteString(fmt.Sprintf("docker build -t %s .\n", imgTag))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file .env -p %d:%d %s\n",
			containerName, port, port, imgTag))
	default:
		repoURL := app.Repo
		if tok := d.githubAccessToken(ctx, app.Repo); tok != "" {
			if strings.HasPrefix(repoURL, "https://") {
				repoURL = "https://x-access-token:" + tok + "@" + strings.TrimPrefix(repoURL, "https://")
			}
		}
		branchFlag := ""
		if app.Branch != "" {
			branchFlag = fmt.Sprintf("--branch %q ", app.Branch)
		}
		imgTag := fmt.Sprintf("%s:%d", containerName, dep.ID)
		script.WriteString("rm -rf src\n")
		script.WriteString(fmt.Sprintf("git clone --depth 1 --single-branch %s%q src\n", branchFlag, repoURL))
		script.WriteString("cd src\n")
		script.WriteString(fmt.Sprintf("docker build -t %s .\n", imgTag))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file %s/.env -p %d:%d %s\n",
			containerName, appDir, port, port, imgTag))
	}

	if err := d.store.SetStatus(ctx, dep.ID, store.Starting); err != nil {
		return 0, err
	}

	runErr := d.runRemoteSSH(ctx, srv, addr, script.String(), out)
	if runErr != nil {
		return 0, &failure{problem.DeployStart, withoutOutput(runErr)}
	}
	return 0, nil
}

func (d *Deployer) runRemoteSSH(ctx context.Context, srv store.RemoteServer, addr, script string, out io.Writer) error {
	if d.remoteRunner != nil {
		return d.remoteRunner(ctx, srv, addr, script, out)
	}
	args := []string{
		"-o", "BatchMode=yes",
		"-o", "StrictHostKeyChecking=accept-new",
		"-o", "UserKnownHostsFile=" + filepath.Join(d.dataDir, "known_hosts"),
		"-o", fmt.Sprintf("ConnectTimeout=%d", max(srv.TimeoutSec, 10)),
		"-p", strconv.Itoa(max(srv.SSHPort, 22)),
	}
	if srv.SSHKeyID > 0 {
		pemKey, err := d.SSHPrivateKey(ctx, srv.SSHKeyID)
		if err != nil {
			return err
		}
		tmp, err := os.CreateTemp("", "surn-remote-ssh-*")
		if err != nil {
			return err
		}
		keyPath := tmp.Name()
		defer func() { _ = os.Remove(keyPath) }()
		_ = tmp.Chmod(0o600)
		_, _ = tmp.WriteString(pemKey)
		_ = tmp.Close()
		args = append(args, "-i", keyPath, "-o", "IdentitiesOnly=yes")
	}
	user := srv.SSHUser
	if user == "" {
		user = "root"
	}
	args = append(args, user+"@"+addr, "sh -s")

	limited, cancel := context.WithTimeout(ctx, max(d.timing.BuildLimit, 5*time.Minute))
	defer cancel()
	_, err := command.RunInput(limited, script, out, nil, "ssh", args...)
	return err
}

// Keep docker import referenced when no other symbol uses it directly here.
var _ docker.Commit
