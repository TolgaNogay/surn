package docker

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

const caddyImage = "caddy:2-alpine"

var ErrPortInUse = errors.New("a port for websites is already used")

// Route sends the visitors of a domain to a deployment.
type Route struct {
	Domain              string
	Deployment, Project int64
	Port                int
	// Upstream and Network are used for services that are not deployments (for
	// example the private Roundcube container). When set, Upstream is used as-is.
	Upstream      string
	Network       string
	HTTP, NoIndex bool
	Redirect      string
	Permanent     bool
}

// Caddy receives all visitors. It runs in its own container and keeps working while the panel is stopped.
type Caddy struct {
	Docker              *Docker
	Dir                 string // holds the Caddyfile
	BindIP              string // empty for every address
	HTTPPort, HTTPSPort int
	PanelDomain         string
	PanelUpstream       string
}

func (c *Caddy) name() string { return c.Docker.Prefix + "-caddy" }

// URL is where visitors find a domain.
func (c *Caddy) URL(domain string) string {
	scheme, port, usual := "https", c.HTTPSPort, 443
	if isLocal(domain) || strings.HasPrefix(domain, "http://") {
		domain = strings.TrimPrefix(domain, "http://")
		scheme, port, usual = "http", c.HTTPPort, 80
	}
	if port != usual {
		domain = fmt.Sprintf("%s:%d", domain, port)
	}
	return scheme + "://" + domain
}

// isLocal is true for names that only work on this machine, which get no certificate.
func isLocal(domain string) bool { return strings.HasSuffix(domain, ".localhost") }

// render gives the same text for the same routes. Domains were validated when they were typed.
func (c *Caddy) render(routes []Route) string {
	routes = slices.Clone(routes)
	if c.PanelDomain != "" && c.PanelUpstream != "" {
		routes = append(routes, Route{Domain: c.PanelDomain, Upstream: c.PanelUpstream, Network: c.name(), NoIndex: true})
	}
	slices.SortFunc(routes, func(a, b Route) int { return strings.Compare(a.Domain, b.Domain) })
	var b strings.Builder
	b.WriteString("# Written by Surn, changes are lost.\n{\n\tadmin localhost:2019\n}\n")
	for _, r := range routes {
		site := r.Domain
		if r.HTTP || isLocal(site) {
			site = "http://" + site
		}
		fmt.Fprintf(&b, "\n%s {\n", site)
		if r.NoIndex {
			b.WriteString("\theader X-Robots-Tag noindex\n")
		}
		b.WriteString("\tlog {\n\t\toutput stdout\n\t\tformat json\n\t}\n")
		if r.Redirect != "" {
			code := 302
			if r.Permanent {
				code = 301
			}
			fmt.Fprintf(&b, "\tredir %s{uri} %d\n", r.Redirect, code)
		} else {
			upstream := r.Upstream
			if upstream == "" {
				upstream = fmt.Sprintf("%s:%d", c.Docker.container(r.Deployment), r.Port)
			}
			fmt.Fprintf(&b, "\treverse_proxy %s\n", upstream)
		}
		b.WriteString("}\n")
	}
	return b.String()
}

// Apply makes Caddy serve exactly these routes, without dropping a visitor. When it
// fails, the routes from before stay in use.
func (c *Caddy) Apply(ctx context.Context, routes []Route) error {
	running, exists, hasHostGateway, err := c.state(ctx)
	if err != nil {
		return err
	}
	if len(routes) == 0 && !exists && c.PanelDomain == "" {
		return nil // nobody needs it yet
	}
	// Readable for all: root in the container is not allowed to read what belongs to
	// others. The data directory around it stays closed on this machine.
	if err := os.MkdirAll(c.Dir, 0o755); err != nil {
		return err
	}
	file, next := filepath.Join(c.Dir, "Caddyfile"), filepath.Join(c.Dir, "Caddyfile.next")
	if _, err := os.Stat(file); err != nil {
		if err := os.WriteFile(file, []byte(c.render(nil)), 0o644); err != nil {
			return err
		}
	}
	if !running || (c.PanelDomain != "" && !hasHostGateway) {
		if err := c.start(ctx, exists); err != nil {
			return err
		}
	}
	wanted := map[string]bool{}
	for _, r := range routes {
		network := r.Network
		if network == "" {
			network = c.Docker.network(r.Project)
		}
		wanted[network] = true
	}
	joined, err := c.networks(ctx)
	if err != nil {
		return err
	}
	for network := range wanted {
		if !slices.Contains(joined, network) {
			if _, err := c.Docker.run(ctx, nil, "network", "connect", network, c.name()); err != nil {
				return err
			}
		}
	}
	if err := os.WriteFile(next, []byte(c.render(routes)), 0o644); err != nil {
		return err
	}
	if _, err := c.Docker.run(ctx, nil, "exec", c.name(), "caddy", "validate", "--adapter", "caddyfile", "--config", "/etc/caddy/Caddyfile.next"); err != nil {
		return err
	}
	if err := c.reload(ctx, "Caddyfile.next"); err != nil {
		return err
	}
	// Only a file that Caddy took is kept, as it starts with it after a reboot.
	if err := os.Rename(next, file); err != nil {
		return err
	}
	for _, network := range joined {
		if strings.HasPrefix(network, c.Docker.Prefix+"-project-") && !wanted[network] {
			if _, err := c.Docker.run(ctx, nil, "network", "disconnect", network, c.name()); err != nil {
				return err
			}
		}
	}
	return nil
}

func (c *Caddy) reload(ctx context.Context, file string) (err error) {
	for range 20 { // right after its start Caddy does not listen yet
		_, err = c.Docker.run(ctx, nil, "exec", c.name(), "caddy", "reload", "--adapter", "caddyfile", "--config", "/etc/caddy/"+file)
		if err == nil || ctx.Err() != nil || !strings.Contains(err.Error(), "connection refused") {
			return err
		}
		time.Sleep(250 * time.Millisecond)
	}
	return err
}

func (c *Caddy) ports() string { return fmt.Sprintf("%s:%d:%d", c.BindIP, c.HTTPPort, c.HTTPSPort) }

func (c *Caddy) state(ctx context.Context) (running, exists, hasHostGateway bool, err error) {
	out, err := c.Docker.run(ctx, nil, "ps", "--all", "--filter", "label=surn.proxy="+c.Docker.Prefix, "--format", `{{.State}} {{.Label "surn.ports"}} {{.Label "surn.host-gateway"}}`)
	if err != nil || out == "" {
		return false, false, false, err
	}
	// With other ports it has to be made again.
	parts := strings.Fields(out)
	return len(parts) >= 2 && parts[0] == "running" && parts[1] == c.ports(), true, len(parts) >= 3 && parts[2] == "true", nil
}

func (c *Caddy) start(ctx context.Context, exists bool) error {
	if exists {
		if _, err := c.Docker.run(ctx, nil, "rm", "--force", c.name()); err != nil {
			return err
		}
	} else if err := c.portsFree(); err != nil {
		return err
	}
	// Its own network from the start. In Docker's default one it would look up names
	// elsewhere, and go on doing so for seconds after it joins the network of an app.
	if err := c.Docker.ensureNetwork(ctx, c.name()); err != nil {
		return err
	}
	publish := func(port, inside int, protocol string) string {
		address := fmt.Sprintf("%d:%d/%s", port, inside, protocol)
		if c.BindIP != "" {
			address = c.BindIP + ":" + address
		}
		return address
	}
	_, err := c.Docker.run(ctx, nil, "run", "--detach", "--name", c.name(), "--network", c.name(), "--restart", "unless-stopped",
		"--label", "surn.proxy="+c.Docker.Prefix, "--label", "surn.ports="+c.ports(), "--label", "surn.host-gateway=true", "--add-host", "host.docker.internal:host-gateway",
		"--publish", publish(c.HTTPPort, 80, "tcp"), "--publish", publish(c.HTTPSPort, 443, "tcp"), "--publish", publish(c.HTTPSPort, 443, "udp"),
		"--volume", c.Dir+":/etc/caddy:ro", "--volume", c.name()+"-data:/data", "--volume", c.name()+"-config:/config",
		"--log-driver", "json-file", "--log-opt", "max-size=10m", "--log-opt", "max-file=3",
		"--security-opt", "no-new-privileges", "--cap-drop", "ALL", "--cap-add", "NET_BIND_SERVICE",
		caddyImage)
	if err == nil {
		return nil
	}
	// Docker leaves a container behind that never started.
	c.Docker.run(context.WithoutCancel(ctx), nil, "rm", "--force", c.name())
	for _, sign := range []string{"port is already allocated", "address already in use", "ports are not available", "port is already in use"} {
		if strings.Contains(err.Error(), sign) {
			return fmt.Errorf("%w: %d or %d: %v", ErrPortInUse, c.HTTPPort, c.HTTPSPort, err)
		}
	}
	return err
}

// portsFree finds a taken port where Docker itself says nothing, as OrbStack does.
func (c *Caddy) portsFree() error {
	for _, port := range []int{c.HTTPPort, c.HTTPSPort} {
		// Asking for an answer works without the right to open the port.
		conn, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(port)), time.Second)
		if err == nil {
			conn.Close()
			return fmt.Errorf("%w: %d", ErrPortInUse, port)
		}
	}
	return nil
}

func (c *Caddy) networks(ctx context.Context) ([]string, error) {
	out, err := c.Docker.run(ctx, nil, "inspect", "--format", "{{range $name, $_ := .NetworkSettings.Networks}}{{$name}} {{end}}", c.name())
	return strings.Fields(out), err
}
