package containers

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

type Info struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Image     string `json:"image"`
	State     string `json:"state"`
	Status    string `json:"status"`
	Ports     string `json:"ports"`
	CreatedAt string `json:"createdAt"`
}

var validID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)

func ValidTarget(id string) bool {
	return validID.MatchString(id)
}

type dockerRow struct {
	ID        string `json:"ID"`
	Names     string `json:"Names"`
	Image     string `json:"Image"`
	State     string `json:"State"`
	Status    string `json:"Status"`
	Ports     string `json:"Ports"`
	CreatedAt string `json:"CreatedAt"`
}

// ParseDockerPS parses newline-delimited JSON output from `docker ps -a --format '{{json .}}'`.
func ParseDockerPS(raw string) ([]Info, error) {
	lines := strings.Split(strings.TrimSpace(raw), "\n")
	out := make([]Info, 0, len(lines))
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		var row dockerRow
		if err := json.Unmarshal([]byte(line), &row); err != nil {
			return nil, fmt.Errorf("parse docker ps row: %w", err)
		}
		shortID := row.ID
		if len(shortID) > 12 {
			shortID = shortID[:12]
		}
		name := strings.TrimPrefix(row.Names, "/")
		if name == "" {
			name = shortID
		}
		out = append(out, Info{
			ID:        shortID,
			Name:      name,
			Image:     row.Image,
			State:     strings.ToLower(strings.TrimSpace(row.State)),
			Status:    row.Status,
			Ports:     row.Ports,
			CreatedAt: row.CreatedAt,
		})
	}
	return out, nil
}

// List returns all Docker containers on the host.
func List(ctx context.Context) ([]Info, error) {
	cmd := exec.CommandContext(ctx, "docker", "ps", "-a", "--no-trunc", "--format", "{{json .}}")
	var out, errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errBuf.String())
		if msg == "" {
			msg = err.Error()
		}
		return nil, fmt.Errorf("docker ps: %s", msg)
	}
	return ParseDockerPS(out.String())
}

// Action runs start, stop, restart, or remove on a Docker container.
func Action(ctx context.Context, id, action string) error {
	if !ValidTarget(id) {
		return fmt.Errorf("invalid container id")
	}
	var args []string
	switch action {
	case "start", "stop", "restart":
		args = []string{action, id}
	case "remove":
		args = []string{"rm", "-f", id}
	default:
		return fmt.Errorf("unsupported action %q", action)
	}
	cmd := exec.CommandContext(ctx, "docker", args...)
	var errBuf bytes.Buffer
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errBuf.String())
		if msg == "" {
			msg = err.Error()
		}
		return fmt.Errorf("docker %s: %s", action, msg)
	}
	return nil
}

// Logs returns the last N lines of combined stdout/stderr logs for a container.
func Logs(ctx context.Context, id string, tail int) (string, error) {
	if !ValidTarget(id) {
		return "", fmt.Errorf("invalid container id")
	}
	if tail <= 0 || tail > 1000 {
		tail = 200
	}
	cmd := exec.CommandContext(ctx, "docker", "logs", "--tail", strconv.Itoa(tail), "--timestamps", id)
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(out.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", fmt.Errorf("docker logs: %s", msg)
	}
	return out.String(), nil
}
