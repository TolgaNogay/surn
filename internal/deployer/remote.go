package deployer

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"net/url"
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

// A Go quoted string is not a POSIX shell literal: double quotes still expand
// dollar substitutions and backticks. Quote every remote command argument.
func shellLiteral(value string) string {
	return "'" + strings.ReplaceAll(value, "'", `'\''`) + "'"
}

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
	script.WriteString("umask 077\n")
	script.WriteString("command -v docker >/dev/null 2>&1 || { echo 'Docker is not installed on remote server' >&2; exit 1; }\n")
	script.WriteString(fmt.Sprintf("mkdir -p %s && cd %s\n", appDir, appDir))
	script.WriteString(fmt.Sprintf("chmod 700 %s\n", appDir))
	script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > .env.next\nmv -f .env.next .env\n", envB64))

	writeGitBuild := func() {
		repoURL := app.Repo
		gitEnv := ""
		if username, tok := d.gitCredentials(ctx, app.Repo); tok != "" {
			if u, err := url.Parse(repoURL); err == nil && u.Scheme == "https" {
				// Configuration through the environment never persists the token in
				// .git/config or the image build context.
				basic := base64.StdEncoding.EncodeToString([]byte(username + ":" + tok))
				gitEnv = "GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=" + shellLiteral("http.https://"+u.Host+"/.extraheader") + " GIT_CONFIG_VALUE_0=" + shellLiteral("Authorization: Basic "+basic) + " "
			}
		}
		imgTag := fmt.Sprintf("%s:%d", containerName, dep.ID)
		script.WriteString("rm -rf src\n")
		if dep.TargetCommit != "" {
			commit := shellLiteral(dep.TargetCommit)
			script.WriteString(fmt.Sprintf("%sgit -c credential.helper= -c core.hooksPath=/dev/null init -q src\n", gitEnv))
			script.WriteString("cd src\n")
			script.WriteString(fmt.Sprintf("%sgit -c core.hooksPath=/dev/null remote add origin -- %s\n", gitEnv, shellLiteral(repoURL)))
			script.WriteString(fmt.Sprintf("%sgit -c credential.helper= -c core.hooksPath=/dev/null fetch --depth 1 --no-tags origin %s || %sgit -c credential.helper= -c core.hooksPath=/dev/null fetch --no-tags origin\n", gitEnv, commit, gitEnv))
			script.WriteString(fmt.Sprintf("%sgit -c core.hooksPath=/dev/null checkout -q --detach %s\n", gitEnv, commit))
		} else {
			branchFlag := ""
			if app.Branch != "" {
				branchFlag = "--branch " + shellLiteral(app.Branch) + " "
			}
			script.WriteString(fmt.Sprintf("%sgit -c credential.helper= -c core.hooksPath=/dev/null clone --depth 1 --single-branch %s-- %s src\n", gitEnv, branchFlag, shellLiteral(repoURL)))
			script.WriteString("cd src\n")
		}
		script.WriteString(fmt.Sprintf("docker build -t %s .\n", imgTag))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file %s/.env -p %d:%d %s\n",
			containerName, appDir, port, port, imgTag))
	}

	switch app.SourceType {
	case "image":
		script.WriteString(fmt.Sprintf("docker pull %s\n", shellLiteral(app.Image)))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file .env -p %d:%d %s\n",
			containerName, port, port, shellLiteral(app.Image)))
	case "compose":
		composeB64 := base64.StdEncoding.EncodeToString([]byte(app.ComposeYAML))
		script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > compose.yaml\n", composeB64))
		script.WriteString(fmt.Sprintf("docker compose -p %s up -d --remove-orphans\n", containerName))
	case "dockerfile":
		if app.Repo != "" {
			writeGitBuild()
			break
		}
		dfB64 := base64.StdEncoding.EncodeToString([]byte(app.ComposeYAML))
		imgTag := fmt.Sprintf("%s:%d", containerName, dep.ID)
		script.WriteString(fmt.Sprintf("printf '%%s' %q | base64 -d > Dockerfile\n", dfB64))
		script.WriteString(fmt.Sprintf("docker build -t %s .\n", imgTag))
		script.WriteString(fmt.Sprintf("docker rm -f %s >/dev/null 2>&1 || true\n", containerName))
		script.WriteString(fmt.Sprintf("docker run -d --name %s --restart unless-stopped --env-file .env -p %d:%d %s\n",
			containerName, port, port, imgTag))
	default:
		writeGitBuild()
	}

	if err := d.store.SetStatus(ctx, dep.ID, store.Starting); err != nil {
		return 0, err
	}

	runErr := d.runRemoteSSH(ctx, srv, addr, script.String(), out)
	if runErr != nil {
		return 0, &failure{problem.DeployStart, withoutOutput(runErr)}
	}
	if err := d.store.Promote(ctx, dep.ID, port); err != nil {
		return 0, err
	}
	out.step("Live")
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
	if !project.ValidSSHUser(user) {
		return fmt.Errorf("invalid SSH login name")
	}
	args = append(args, "--", user+"@"+addr, "sh -s")

	limited, cancel := context.WithTimeout(ctx, max(d.timing.BuildLimit, 5*time.Minute))
	defer cancel()
	_, err := command.RunInput(limited, script, out, nil, "ssh", args...)
	return err
}

// Keep docker import referenced when no other symbol uses it directly here.
var _ docker.Commit
