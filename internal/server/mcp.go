package server

import (
	"context"
	"encoding/json"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"surn/internal/problem"
	"surn/internal/store"
)

type mcpRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

type mcpResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Result  any             `json:"result,omitempty"`
	Error   *mcpRPCError    `json:"error,omitempty"`
}

type mcpRPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

func (s *server) mcpHandler(w http.ResponseWriter, r *http.Request) {
	adv, err := s.store.AdvancedSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	if adv.MCPServer != "enabled" {
		writeError(w, http.StatusNotFound, problem.UnknownAddress)
		return
	}
	team, err := s.store.TeamSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	if !team.MCPEnabled {
		writeError(w, http.StatusNotFound, problem.UnknownAddress)
		return
	}
	ip, hasIP := s.clientIP(r)
	if !ipAllowed(adv.AllowedIPs, ip, hasIP) {
		writeError(w, http.StatusForbidden, problem.CrossOrigin)
		return
	}
	if _, ok := s.session(w, r); !ok {
		return
	}

	if r.Method == http.MethodGet {
		writeJSON(w, http.StatusOK, map[string]any{
			"name":            "Surn",
			"version":         currentPanelVersion,
			"protocolVersion": "2024-11-05",
			"transport":       "streamable-http",
			"endpoint":        "/mcp",
			"tools":           []string{"list_projects", "list_resources", "get_resource", "list_recent_deployments", "get_panel_status", "get_logs", "list_backup_executions"},
		})
		return
	}

	var req mcpRequest
	if !s.readJSON(w, r, &req) {
		return
	}

	switch req.Method {
	case "notifications/initialized":
		w.WriteHeader(http.StatusNoContent)
	case "initialize":
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"protocolVersion": "2024-11-05",
				"capabilities":    map[string]any{"tools": map[string]any{}},
				"serverInfo":      map[string]any{"name": "Surn", "version": currentPanelVersion},
			},
		})
	case "ping":
		writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}})
	case "tools/list":
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"tools": []map[string]any{
					mcpTool("list_projects", "List Surn projects and their environments", map[string]any{}),
					mcpTool("list_resources", "List resource summaries across all Surn projects", map[string]any{}),
					mcpTool("get_resource", "Read a resource summary without secrets or Compose contents", map[string]any{"id": map[string]any{"type": "integer", "minimum": 1}}),
					mcpTool("list_recent_deployments", "List recent deployment status and commit summaries", map[string]any{"limit": map[string]any{"type": "integer", "minimum": 1, "maximum": 50}}),
					mcpTool("get_panel_status", "Read Surn general settings and server identity", map[string]any{}),
					mcpTool("get_logs", "Read system, server, proxy, application, or build logs in a time range. App and build logs are masked using the resource's log settings. Timestamps are Unix milliseconds; when truncated, use until=first_timestamp to page backwards.", map[string]any{
						"source":  map[string]any{"type": "string", "enum": []string{"system", "server", "proxy", "app", "build"}, "default": "app"},
						"app_id":  map[string]any{"type": "integer", "minimum": 1, "description": "Optional resource ID for app/build logs"},
						"project": map[string]any{"type": "string", "description": "Optional exact project name filter"},
						"since":   map[string]any{"type": "integer", "description": "Optional inclusive Unix timestamp in milliseconds; defaults to one hour ago"},
						"until":   map[string]any{"type": "integer", "description": "Optional inclusive Unix timestamp in milliseconds; defaults to now"},
					}),
					mcpTool("list_backup_executions", "List volume backup executions for a Surn application resource", map[string]any{
						"app_id": map[string]any{"type": "integer", "minimum": 1, "description": "Application resource ID"},
					}),
				},
			},
		})
	case "tools/call":
		var call struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(req.Params, &call); err != nil {
			writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "invalid tool arguments"}})
			return
		}
		var payload any
		switch call.Name {
		case "list_projects":
			projects, err := s.store.Projects(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = projects
		case "get_panel_status":
			gen, err := s.store.GeneralSettings(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = gen
		case "list_resources":
			resources, err := s.mcpResources(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: "could not list resources"}})
				return
			}
			payload = resources
		case "get_resource":
			id, ok := mcpInteger(call.Arguments["id"])
			if !ok || id < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive resource id is required"}})
				return
			}
			app, err := s.store.App(r.Context(), id)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "resource not found"}})
				return
			}
			projects, _ := s.store.Projects(r.Context())
			projectName := ""
			for _, p := range projects {
				if p.ID == app.ProjectID {
					projectName = p.Name
					break
				}
			}
			payload = mcpResourceOf(app, projectName)
		case "list_recent_deployments":
			limit, ok := mcpInteger(call.Arguments["limit"])
			if !ok || limit == 0 {
				limit = 20
			}
			if limit < 1 || limit > 50 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "limit must be between 1 and 50"}})
				return
			}
			deployments, err := s.store.RecentDeployments(r.Context(), int(limit))
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: "could not list deployments"}})
				return
			}
			payload = deployments
		case "get_logs":
			source := "app"
			if raw, ok := call.Arguments["source"].(string); ok && raw != "" {
				source = raw
			}
			if !validMonitorLogSource(source) {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "source must be system, server, proxy, app, or build"}})
				return
			}
			now := time.Now().UnixMilli()
			since := now - int64(time.Hour/time.Millisecond)
			until := now
			for key, target := range map[string]*int64{"since": &since, "until": &until} {
				if raw, exists := call.Arguments[key]; exists {
					value, valid := mcpInteger(raw)
					if !valid || value < 0 {
						writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: key + " must be a Unix timestamp in milliseconds"}})
						return
					}
					*target = value
				}
			}
			if until > now {
				until = now
			}
			if since < now-int64(7*24*time.Hour/time.Millisecond) {
				since = now - int64(7*24*time.Hour/time.Millisecond)
			}
			if since > until {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "since must be earlier than or equal to until"}})
				return
			}
			var appID int64
			if raw, exists := call.Arguments["app_id"]; exists {
				var valid bool
				appID, valid = mcpInteger(raw)
				if !valid || appID < 1 || source != "app" && source != "build" {
					writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "app_id must be a positive resource ID and can only be used with app or build logs"}})
					return
				}
			}
			projectName, ok := call.Arguments["project"].(string)
			if !ok {
				projectName = ""
			}
			ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
			defer cancel()
			payload, err = s.monitorLogData(ctx, source, since, until, appID, projectName)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: "could not read logs"}})
				return
			}
		case "list_backup_executions":
			appID, ok := mcpInteger(call.Arguments["app_id"])
			if !ok || appID < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive application resource ID is required"}})
				return
			}
			payload, err = s.store.AppBackups(r.Context(), appID)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "could not list backup executions for resource"}})
				return
			}
		default:
			writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "unknown tool"}})
			return
		}
		raw, _ := json.Marshal(payload)
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result: map[string]any{
				"content": []map[string]any{{"type": "text", "text": string(raw)}},
			},
		})
	default:
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error:   &mcpRPCError{Code: -32601, Message: "method not found"},
		})
	}
}

type mcpResourceSummary struct {
	ID            int64  `json:"id"`
	ProjectID     int64  `json:"projectId"`
	Project       string `json:"project"`
	EnvironmentID int64  `json:"environmentId"`
	Environment   string `json:"environment"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	Kind          string `json:"kind"`
	SourceType    string `json:"sourceType"`
	Repo          string `json:"repo,omitempty"`
	Branch        string `json:"branch,omitempty"`
	Domain        string `json:"domain,omitempty"`
	Port          int    `json:"port"`
	Image         string `json:"image,omitempty"`
	Deployed      bool   `json:"deployed"`
	Latest        string `json:"latestDeployment,omitempty"`
}

func mcpTool(name, description string, properties map[string]any) map[string]any {
	return map[string]any{"name": name, "description": description, "inputSchema": map[string]any{"type": "object", "properties": properties}}
}

func mcpInteger(value any) (int64, bool) {
	number, ok := value.(float64)
	if !ok || number != float64(int64(number)) {
		return 0, false
	}
	return int64(number), true
}

func mcpResourceOf(app store.App, projectName string) mcpResourceSummary {
	return mcpResourceSummary{ID: app.ID, ProjectID: app.ProjectID, Project: projectName, EnvironmentID: app.EnvironmentID, Environment: app.Environment,
		Name: app.Name, Description: app.Description, Kind: app.Kind, SourceType: app.SourceType, Repo: app.Repo, Branch: app.Branch,
		Domain: app.Domain, Port: app.Port, Image: app.Image, Deployed: app.Live != 0, Latest: string(app.Latest)}
}

func (s *server) mcpResources(ctx context.Context) ([]mcpResourceSummary, error) {
	projects, err := s.store.Projects(ctx)
	if err != nil {
		return nil, err
	}
	names := make(map[int64]string, len(projects))
	for _, p := range projects {
		names[p.ID] = p.Name
	}
	var out []mcpResourceSummary
	for _, p := range projects {
		for _, env := range p.Environments {
			apps, err := s.store.Apps(ctx, env.ID)
			if err != nil {
				return nil, err
			}
			for _, app := range apps {
				out = append(out, mcpResourceOf(app, names[app.ProjectID]))
			}
		}
	}
	return out, nil
}

func ipAllowed(raw string, ip netip.Addr, ok bool) bool {
	tokens := splitListTokens(raw)
	if len(tokens) == 0 {
		return true
	}
	if !ok {
		return false
	}
	ip = ip.Unmap()
	for _, tok := range tokens {
		if strings.Contains(tok, "/") {
			if pfx, err := netip.ParsePrefix(tok); err == nil && pfx.Contains(ip) {
				return true
			}
		} else if addr, err := netip.ParseAddr(tok); err == nil && addr.Unmap() == ip {
			return true
		}
	}
	return false
}
