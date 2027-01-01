package addons

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
)

type CustomSpec struct {
	ID      string
	Image   string
	Command string
	Ports   string
	Token   string
}

type RuntimeStatus struct {
	Installed bool   `json:"installed"`
	Running   bool   `json:"running"`
	State     string `json:"state"`
	Image     string `json:"image"`
}

var Catalog = []Definition{
	{ID: "cloudflared", Image: "cloudflare/cloudflared:latest", RequiresToken: true},
	{ID: "tailscale", Image: "tailscale/tailscale:latest", RequiresToken: true},
	{ID: "dozzle", Image: "amir20/dozzle:latest", RequiresToken: false},
	{ID: "netdata", Image: "netdata/netdata:stable", RequiresToken: false},
	{ID: "crowdsec", Image: "crowdsecurity/crowdsec:latest", RequiresToken: false},
}

func Find(id string) (Definition, bool) {
	for _, d := range Catalog {
		if d.ID == id {
			return d, true
		}
	}
	return Definition{}, false
}

func ContainerName(prefix, id string) string {
	return prefix + "-addon-" + id
}

func volumeName(prefix, id string) string {
	return prefix + "-addon-" + id + "-data"
}

func runDocker(ctx context.Context, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "docker", args...)
	var out, errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errBuf.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", fmt.Errorf("docker %s: %s", args[0], msg)
	}
	return strings.TrimSpace(out.String()), nil
}

type Definition struct {
	ID            string `json:"id"`
	Image         string `json:"image"`
	RequiresToken bool   `json:"requiresToken"`
}

func StatusFor(ctx context.Context, prefix, id, fallbackImage string) RuntimeStatus {
	raw, err := runDocker(ctx, "inspect", "--format", "{{.State.Status}}|{{.Config.Image}}", ContainerName(prefix, id))
	if err != nil {
		return RuntimeStatus{Image: fallbackImage, State: "not_installed"}
	}
	parts := strings.SplitN(raw, "|", 2)
	state := strings.TrimSpace(parts[0])
	img := fallbackImage
	if len(parts) == 2 && strings.TrimSpace(parts[1]) != "" {
		img = strings.TrimSpace(parts[1])
	}
	return RuntimeStatus{
		Installed: true,
		Running:   state == "running",
		State:     state,
		Image:     img,
	}
}

func Status(ctx context.Context, prefix, id string) RuntimeStatus {
	def, ok := Find(id)
	if !ok {
		return RuntimeStatus{}
	}
	return StatusFor(ctx, prefix, id, def.Image)
}

func Start(ctx context.Context, prefix, id, token, hostname string) error {
	return StartWithImage(ctx, prefix, id, token, hostname, "")
}

// StartWithImage starts a built-in add-on with an optional explicit image tag.
func StartWithImage(ctx context.Context, prefix, id, token, hostname, image string) error {
	def, ok := Find(id)
	if !ok {
		return fmt.Errorf("unknown addon %q", id)
	}
	name := ContainerName(prefix, id)
	if strings.TrimSpace(image) == "" {
		image = def.Image
	}
	_, _ = runDocker(ctx, "rm", "-f", name)

	var args []string
	switch id {
	case "cloudflared":
		args = []string{
			"run", "-d",
			"--name", name,
			"--restart", "unless-stopped",
			"--network", "host",
			image,
			"tunnel", "--no-autoupdate", "run", "--token", token,
		}
	case "tailscale":
		host := strings.TrimSpace(hostname)
		if host == "" {
			host = "surn-server"
		}
		args = []string{
			"run", "-d",
			"--name", name,
			"--restart", "unless-stopped",
			"--network", "host",
			"--cap-add", "NET_ADMIN",
			"-v", volumeName(prefix, id) + ":/var/lib/tailscale",
			"-e", "TS_AUTHKEY=" + token,
			"-e", "TS_HOSTNAME=" + host,
			"-e", "TS_STATE_DIR=/var/lib/tailscale",
			image,
		}
	case "dozzle":
		args = []string{
			"run", "-d",
			"--name", name,
			"--restart", "unless-stopped",
			"-p", "127.0.0.1:8888:8080",
			"-e", "DOZZLE_BASE=/api/addons/dozzle/ui",
			"-v", "/var/run/docker.sock:/var/run/docker.sock:ro",
			image,
		}
	case "netdata":
		args = []string{
			"run", "-d",
			"--name", name,
			"--restart", "unless-stopped",
			"--cap-add", "SYS_PTRACE",
			"-p", "127.0.0.1:19999:19999",
			"-v", "/proc:/host/proc:ro",
			"-v", "/sys:/host/sys:ro",
			"-v", "/var/run/docker.sock:/var/run/docker.sock:ro",
			image,
		}
	case "crowdsec":
		args = []string{
			"run", "-d",
			"--name", name,
			"--restart", "unless-stopped",
			"-p", "127.0.0.1:8085:8080",
			"-v", volumeName(prefix, id) + "-data:/var/lib/crowdsec/data",
			"-v", volumeName(prefix, id) + "-etc:/etc/crowdsec",
			image,
		}
	default:
		return fmt.Errorf("unknown addon %q", id)
	}
	_, err := runDocker(ctx, args...)
	if err != nil {
		// docker run can leave a stopped container behind after a pull, port, or
		// capability failure. Remove it so the next retry starts cleanly and the
		// UI does not report a misleading installed state.
		_, _ = runDocker(context.WithoutCancel(ctx), "rm", "-f", name)
	}
	return err
}

func Update(ctx context.Context, prefix, id, token, hostname string) error {
	return UpdateWithImage(ctx, prefix, id, token, hostname, "")
}

func UpdateWithImage(ctx context.Context, prefix, id, token, hostname, image string) error {
	def, ok := Find(id)
	if !ok {
		return fmt.Errorf("unknown addon %q", id)
	}
	if strings.TrimSpace(image) == "" {
		image = def.Image
	}
	if _, err := runDocker(ctx, "pull", image); err != nil {
		return err
	}
	return StartWithImage(ctx, prefix, id, token, hostname, image)
}

var imageTagPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

func ImageWithTag(base, tag string) (string, error) {
	tag = strings.TrimSpace(tag)
	if tag == "" {
		return base, nil
	}
	if !imageTagPattern.MatchString(tag) {
		return "", fmt.Errorf("invalid image tag")
	}
	repo := base
	if colon := strings.LastIndex(repo, ":"); colon > strings.LastIndex(repo, "/") {
		repo = repo[:colon]
	}
	return repo + ":" + tag, nil
}

// LocalPorts binds custom add-ons to the host loopback interface.
func LocalPorts(raw string) ([]string, error) {
	var ports []string
	for _, mapping := range strings.Fields(strings.ReplaceAll(raw, ",", " ")) {
		pair, proto, hasProto := strings.Cut(strings.TrimPrefix(mapping, "127.0.0.1:"), "/")
		if hasProto && proto != "tcp" && proto != "udp" && proto != "sctp" {
			return nil, fmt.Errorf("invalid port protocol")
		}
		host, container, found := strings.Cut(pair, ":")
		if !found {
			container = host
			host = ""
		}
		for _, port := range []string{host, container} {
			if port == "" && container != "" {
				continue
			}
			if n, err := strconv.ParseUint(port, 10, 16); err != nil || n == 0 {
				return nil, fmt.Errorf("invalid port mapping")
			}
		}
		local := "127.0.0.1:" + host + ":" + container
		if hasProto {
			local += "/" + proto
		}
		ports = append(ports, local)
	}
	return ports, nil
}

func StartCustom(ctx context.Context, prefix string, spec CustomSpec) error {
	ports, err := LocalPorts(spec.Ports)
	if err != nil {
		return err
	}
	name := ContainerName(prefix, spec.ID)
	_, _ = runDocker(ctx, "rm", "-f", name)

	args := []string{
		"run", "-d",
		"--name", name,
		"--restart", "unless-stopped",
	}
	for _, p := range ports {
		args = append(args, "-p", p)
	}
	if spec.Token != "" {
		args = append(args, "-e", "ADDON_TOKEN="+spec.Token)
	}
	args = append(args, spec.Image)
	if spec.Command != "" {
		args = append(args, strings.Fields(spec.Command)...)
	}
	_, err = runDocker(ctx, args...)
	return err
}

func UpdateCustom(ctx context.Context, prefix string, spec CustomSpec) error {
	if _, err := runDocker(ctx, "pull", spec.Image); err != nil {
		return err
	}
	return StartCustom(ctx, prefix, spec)
}

func StopAny(ctx context.Context, prefix, id string) error {
	_, err := runDocker(ctx, "stop", ContainerName(prefix, id))
	return err
}

func RemoveAny(ctx context.Context, prefix, id string) error {
	_, _ = runDocker(ctx, "rm", "-f", ContainerName(prefix, id))
	if id == "tailscale" {
		_, _ = runDocker(ctx, "volume", "rm", "-f", volumeName(prefix, id))
	}
	return nil
}

func Stop(ctx context.Context, prefix, id string) error {
	if _, ok := Find(id); !ok {
		return fmt.Errorf("unknown addon %q", id)
	}
	return StopAny(ctx, prefix, id)
}

func Remove(ctx context.Context, prefix, id string) error {
	if _, ok := Find(id); !ok {
		return fmt.Errorf("unknown addon %q", id)
	}
	return RemoveAny(ctx, prefix, id)
}
