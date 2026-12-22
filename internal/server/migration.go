package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const migrationResponseLimit = 8 << 20

type migrationScanInput struct {
	Provider string `json:"provider"`
	BaseURL  string `json:"baseUrl"`
	Token    string `json:"token"`
}

type migrationSource struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Kind       string `json:"kind"`
	Domain     string `json:"domain,omitempty"`
	Repository string `json:"repository,omitempty"`
	Branch     string `json:"branch,omitempty"`
	ComposeYML string `json:"composeYaml,omitempty"`
	Image      string `json:"image,omitempty"`
}

func (s *server) scanMigrationSource(w http.ResponseWriter, r *http.Request) {
	var in migrationScanInput
	if !s.readJSON(w, r, &in) {
		return
	}
	in.Provider = strings.ToLower(strings.TrimSpace(in.Provider))
	in.BaseURL = strings.TrimSpace(in.BaseURL)
	in.Token = strings.TrimSpace(in.Token)
	base, err := migrationBaseURL(in.Provider, in.BaseURL)
	if err != nil || in.Token == "" || len(in.Token) > 4096 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: "migration_connection_invalid"})
		return
	}
	advanced, err := s.store.AdvancedSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if !migrationTargetAllowed(r.Context(), base, advanced.AllowedInternalTargets, advanced.LocalhostTargets) {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: "migration_target_blocked"})
		return
	}
	client := migrationHTTPClient(advanced.AllowedInternalTargets, advanced.LocalhostTargets)
	var items []migrationSource
	if in.Provider == "coolify" {
		items, err = scanCoolify(r.Context(), client, base, in.Token)
	} else {
		items, err = scanDokploy(r.Context(), client, base, in.Token)
	}
	if err != nil {
		writeJSON(w, http.StatusBadGateway, errorBody{Error: "migration_scan_failed"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"provider": in.Provider, "items": items})
}

func migrationHTTPClient(allowRaw, localhostMode string) *http.Client {
	allowed := splitListTokens(allowRaw)
	dialer := &net.Dialer{Timeout: 8 * time.Second}
	transport := &http.Transport{DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil {
			return nil, err
		}
		ips := net.ParseIP(host)
		var candidates []net.IP
		if ips != nil {
			candidates = []net.IP{ips}
		} else {
			candidates, err = net.DefaultResolver.LookupIP(ctx, "ip", host)
			if err != nil {
				return nil, err
			}
		}
		for _, ip := range candidates {
			addr, ok := netip.AddrFromSlice(ip)
			if !ok || !migrationAddrAllowed(host, addr.Unmap(), allowed, localhostMode) {
				continue
			}
			if conn, dialErr := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port)); dialErr == nil {
				return conn, nil
			}
		}
		return nil, errors.New("target address is not allowed or could not be reached")
	}}
	return &http.Client{Timeout: 12 * time.Second, Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func migrationTargetAllowed(ctx context.Context, target *url.URL, allowRaw, localhostMode string) bool {
	host := strings.ToLower(strings.TrimSuffix(target.Hostname(), "."))
	if host == "" {
		return false
	}
	allowed := splitListTokens(allowRaw)
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		if localhostMode == "allowed" {
			return true
		}
		return migrationHostAllowlisted(host, allowed)
	}
	var ips []net.IP
	if ip := net.ParseIP(host); ip != nil {
		ips = []net.IP{ip}
	} else {
		resolved, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
		if err != nil || len(resolved) == 0 {
			return false
		}
		ips = resolved
	}
	for _, ip := range ips {
		addr, ok := netip.AddrFromSlice(ip)
		if !ok || !migrationAddrAllowed(host, addr.Unmap(), allowed, localhostMode) {
			return false
		}
	}
	return true
}

func migrationAddrAllowed(host string, addr netip.Addr, allowed []string, localhostMode string) bool {
	if !(addr.IsPrivate() || addr.IsLoopback() || addr.IsLinkLocalUnicast() || addr.IsUnspecified() || addr.IsLinkLocalMulticast()) {
		return true
	}
	if addr.IsLoopback() && localhostMode == "allowed" {
		return true
	}
	return migrationHostAllowlisted(host, allowed) || migrationIPAllowlisted(addr, allowed)
}

func migrationHostAllowlisted(host string, allowed []string) bool {
	for _, item := range allowed {
		if strings.EqualFold(strings.TrimSuffix(item, "."), host) {
			return true
		}
	}
	return false
}

func migrationIPAllowlisted(addr netip.Addr, allowed []string) bool {
	for _, item := range allowed {
		if prefix, err := netip.ParsePrefix(item); err == nil && prefix.Contains(addr) {
			return true
		}
		if allowedAddr, err := netip.ParseAddr(item); err == nil && allowedAddr.Unmap() == addr {
			return true
		}
	}
	return false
}

func migrationBaseURL(provider, raw string) (*url.URL, error) {
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("invalid API address")
	}
	path := strings.TrimRight(u.Path, "/")
	if provider == "coolify" && !strings.HasSuffix(path, "/api/v1") {
		path += "/api/v1"
	} else if provider == "dokploy" && !strings.HasSuffix(path, "/api") {
		path += "/api"
	} else if provider != "coolify" && provider != "dokploy" {
		return nil, errors.New("unsupported provider")
	}
	u.Path = path
	return u, nil
}

func migrationGet(ctx context.Context, client *http.Client, base *url.URL, path, provider, token string) (any, error) {
	u := *base
	endpoint, query, _ := strings.Cut(path, "?")
	u.Path = strings.TrimRight(base.Path, "/") + endpoint
	u.RawQuery = query
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	if provider == "coolify" {
		req.Header.Set("Authorization", "Bearer "+token)
	} else {
		req.Header.Set("x-api-key", token)
	}
	req.Header.Set("Accept", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("provider returned %s", resp.Status)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, migrationResponseLimit+1))
	if err != nil || len(body) > migrationResponseLimit {
		return nil, errors.New("provider response too large")
	}
	var value any
	if err := json.Unmarshal(body, &value); err != nil {
		return nil, err
	}
	return value, nil
}

func scanCoolify(ctx context.Context, client *http.Client, base *url.URL, token string) ([]migrationSource, error) {
	var out []migrationSource
	for _, endpoint := range []struct{ path, kind string }{{"/applications", "application"}, {"/services", "service"}, {"/databases", "database"}} {
		value, err := migrationGet(ctx, client, base, endpoint.path, "coolify", token)
		if err != nil {
			return nil, err
		}
		for _, row := range migrationRows(value) {
			item := migrationSource{ID: migrationString(row, "uuid", "id"), Name: migrationString(row, "name"), Kind: endpoint.kind,
				Domain: migrationDomain(migrationString(row, "fqdn", "domain")), Repository: migrationString(row, "git_repository", "git_full_url", "repository"),
				Branch: migrationString(row, "git_branch", "branch"), ComposeYML: migrationString(row, "docker_compose_raw", "docker_compose", "compose_file"),
				Image: migrationString(row, "docker_registry_image_name", "image")}
			if item.Name != "" && item.ID != "" {
				out = append(out, item)
			}
		}
	}
	return out, nil
}

func scanDokploy(ctx context.Context, client *http.Client, base *url.URL, token string) ([]migrationSource, error) {
	value, err := migrationGet(ctx, client, base, "/project.all", "dokploy", token)
	if err != nil {
		return nil, err
	}
	var out []migrationSource
	var walk func(any)
	walk = func(node any) {
		if list, ok := node.([]any); ok {
			for _, child := range list {
				walk(child)
			}
			return
		}
		obj, ok := node.(map[string]any)
		if !ok {
			return
		}
		for key, kind := range map[string]string{"applications": "application", "compose": "service", "postgres": "database", "mysql": "database", "mariadb": "database", "mongo": "database", "redis": "database", "libsql": "database"} {
			list, ok := obj[key].([]any)
			if !ok {
				continue
			}
			for _, raw := range list {
				row, ok := raw.(map[string]any)
				if !ok {
					continue
				}
				item := migrationSource{ID: migrationString(row, "applicationId", "composeId", "postgresId", "mysqlId", "mariadbId", "mongoId", "redisId", "libsqlId", "id"),
					Name: migrationString(row, "name", "appName"), Kind: kind, Domain: migrationDomain(migrationString(row, "domains", "domain", "host")),
					Repository: migrationString(row, "customGitUrl", "repository", "gitUrl"), Branch: migrationString(row, "customGitBranch", "branch"),
					ComposeYML: migrationString(row, "composeFile", "compose", "dockerCompose"), Image: migrationString(row, "image", "dockerImage")}
				if item.ID != "" && item.Name != "" {
					out = append(out, item)
				}
			}
		}
		for _, child := range obj {
			walk(child)
		}
	}
	walk(value)
	detailsFetched := 0
	for i := range out {
		if out[i].Kind != "service" || out[i].ComposeYML != "" {
			continue
		}
		if detailsFetched >= 25 {
			break
		}
		detailsFetched++
		detail, err := migrationGet(ctx, client, base, "/compose.one?composeId="+url.QueryEscape(out[i].ID), "dokploy", token)
		if err != nil {
			continue
		}
		if row, ok := detail.(map[string]any); ok {
			out[i].ComposeYML = migrationString(row, "composeFile", "dockerCompose", "compose")
			if out[i].Domain == "" {
				out[i].Domain = migrationDomain(migrationString(row, "domains", "domain", "host"))
			}
			if out[i].Repository == "" {
				out[i].Repository = migrationString(row, "customGitUrl", "repository", "gitUrl")
			}
			if out[i].Branch == "" {
				out[i].Branch = migrationString(row, "customGitBranch", "branch")
			}
		}
	}
	return out, nil
}

func migrationDomain(raw string) string {
	first, _, _ := strings.Cut(strings.TrimSpace(raw), ",")
	first = strings.TrimSpace(first)
	if first == "" {
		return ""
	}
	if strings.Contains(first, "://") {
		if parsed, err := url.Parse(first); err == nil {
			return parsed.Hostname()
		}
	}
	if parsed, err := url.Parse("//" + first); err == nil && parsed.Hostname() != "" {
		return parsed.Hostname()
	}
	return strings.Trim(first, "/")
}

func migrationRows(value any) []map[string]any {
	if list, ok := value.([]any); ok {
		out := make([]map[string]any, 0, len(list))
		for _, raw := range list {
			if row, ok := raw.(map[string]any); ok {
				out = append(out, row)
			}
		}
		return out
	}
	if obj, ok := value.(map[string]any); ok {
		for _, key := range []string{"data", "items", "applications", "services", "databases"} {
			if list, ok := obj[key].([]any); ok {
				return migrationRows(list)
			}
		}
	}
	return nil
}

func migrationString(row map[string]any, keys ...string) string {
	for _, key := range keys {
		if value, ok := row[key].(string); ok && strings.TrimSpace(value) != "" {
			return strings.TrimSpace(value)
		}
		if value, ok := row[key].(float64); ok && value != 0 {
			return fmt.Sprintf("%.0f", value)
		}
	}
	return ""
}
