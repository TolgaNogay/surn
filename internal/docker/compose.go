package docker

import (
	"context"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// ComposeSpec holds the inputs needed to deploy a Docker Compose stack.
type ComposeSpec struct {
	Deployment     int64
	Project        int64
	App            int64
	Port           int
	Alias          string
	PrimaryService string
	ComposeYAML    string
	Env            map[string]string
	StackDir       string
}

func (d *Docker) composeProject(appID int64) string {
	return fmt.Sprintf("%s-app-%d", d.Prefix, appID)
}

// InferPrimaryService picks the exposed service from a Docker Compose YAML document when none was specified.
func InferPrimaryService(composeYAML string) string {
	inServices := false
	servicesIndent := -1
	var first string
	for line := range strings.Lines(composeYAML) {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		indent := len(line) - len(strings.TrimLeft(line, " "))
		if indent == 0 {
			inServices = strings.HasPrefix(trimmed, "services:")
			servicesIndent = -1
			continue
		}
		if !inServices {
			continue
		}
		if servicesIndent == -1 {
			servicesIndent = indent
		}
		if indent == servicesIndent && strings.HasSuffix(trimmed, ":") {
			name := strings.TrimSuffix(trimmed, ":")
			name = strings.Trim(name, `"' `)
			if name == "app" || name == "web" || name == "studio" || name == "wordpress" {
				return name
			}
			if first == "" {
				first = name
			}
		}
	}
	return first
}

// DeployCompose writes the Compose YAML, env file, and Surn proxy override, starts the stack, and attaches it to the project network.
func (d *Docker) DeployCompose(ctx context.Context, s ComposeSpec, log io.Writer) error {
	projectNet := d.network(s.Project)
	if err := d.ensureNetwork(ctx, projectNet); err != nil {
		return err
	}
	primary := strings.TrimSpace(s.PrimaryService)
	if primary == "" {
		primary = InferPrimaryService(s.ComposeYAML)
	}
	if primary == "" {
		return fmt.Errorf("compose file must declare at least one service under services:")
	}

	if err := os.MkdirAll(s.StackDir, 0o700); err != nil {
		return err
	}
	composeFile := filepath.Join(s.StackDir, "docker-compose.yml")
	if err := os.WriteFile(composeFile, []byte(s.ComposeYAML), 0o600); err != nil {
		return err
	}

	var envBuf strings.Builder
	fmt.Fprintf(&envBuf, "PORT=%d\n", s.Port)
	for _, key := range slices.Sorted(maps.Keys(s.Env)) {
		val := strings.ReplaceAll(s.Env[key], "\n", " ")
		fmt.Fprintf(&envBuf, "%s=%s\n", key, val)
	}
	envFile := filepath.Join(s.StackDir, ".env")
	if err := os.WriteFile(envFile, []byte(envBuf.String()), 0o600); err != nil {
		return err
	}

	containerName := d.container(s.Deployment)
	override := fmt.Sprintf(`services:
  %s:
    container_name: %s
    labels:
      %s: %s
      %s: %q
      surn.compose: %q
    ports:
      - "127.0.0.1::%d"
`, primary, containerName, instanceLabel, d.Prefix, deploymentLabel, strconv.FormatInt(s.Deployment, 10), strconv.FormatInt(s.App, 10), s.Port)
	overrideFile := filepath.Join(s.StackDir, "compose.surn.yml")
	if err := os.WriteFile(overrideFile, []byte(override), 0o600); err != nil {
		return err
	}

	proj := d.composeProject(s.App)
	if _, err := d.run(ctx, log, "compose", "-p", proj, "-f", composeFile, "-f", overrideFile, "--env-file", envFile, "up", "-d", "--pull", "missing", "--remove-orphans"); err != nil {
		return err
	}
	if _, err := d.run(ctx, log, "network", "connect", "--alias", containerName, "--alias", s.Alias, projectNet, containerName); err != nil {
		// Ignore already-connected error on idempotent retries; otherwise report.
		if !strings.Contains(err.Error(), "already exists in network") {
			return err
		}
	}
	return nil
}

// RemoveCompose tears down the Docker Compose stack, containers, and anonymous/compose volumes for an app.
func (d *Docker) RemoveCompose(ctx context.Context, stackDir string, appID int64) error {
	composeFile := filepath.Join(stackDir, "docker-compose.yml")
	overrideFile := filepath.Join(stackDir, "compose.surn.yml")
	if _, err := os.Stat(composeFile); err == nil {
		args := []string{"compose", "-p", d.composeProject(appID), "-f", composeFile}
		if _, err := os.Stat(overrideFile); err == nil {
			args = append(args, "-f", overrideFile)
		}
		args = append(args, "down", "-v", "--remove-orphans")
		if _, err := d.run(ctx, nil, args...); err != nil {
			return err
		}
	}
	return os.RemoveAll(stackDir)
}
