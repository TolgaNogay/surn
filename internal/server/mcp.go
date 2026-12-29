package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"surn/internal/addons"
	"surn/internal/containers"
	surnmail "surn/internal/mail"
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

type mcpCallResult struct {
	Content           []map[string]any `json:"content"`
	StructuredContent any              `json:"structuredContent"`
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
			"tools":           []string{"list_projects", "list_resources", "get_resource", "list_recent_deployments", "get_panel_status", "get_logs", "list_backup_executions", "get_deployment", "trigger_deploy", "rollback_deployment", "list_env_keys", "list_containers", "container_action", "get_container_logs", "list_addons", "list_mail_domains", "verify_mail_dns", "list_mailboxes"},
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
					mcpTool("list_resources", "List resource summaries without secrets or Compose contents", map[string]any{"project_id": map[string]any{"type": "integer", "minimum": 1}, "environment_id": map[string]any{"type": "integer", "minimum": 1}, "kind": map[string]any{"type": "string", "enum": []string{"application", "service"}}, "status": map[string]any{"type": "string"}}),
					mcpToolRequired("get_resource", "Read a resource summary without secrets or Compose contents", map[string]any{"id": map[string]any{"type": "integer", "minimum": 1}}, "id"),
					mcpTool("list_recent_deployments", "List recent deployment status and commit summaries", map[string]any{"limit": map[string]any{"type": "integer", "minimum": 1, "maximum": 50}}),
					mcpTool("get_panel_status", "Read Surn general settings and server identity", map[string]any{}),
					mcpTool("get_logs", "Read system, server, proxy, application, or build logs in a time range. App and build logs are masked using the resource's log settings. Timestamps are Unix milliseconds; when truncated, use until=first_timestamp to page backwards.", map[string]any{
						"source":  map[string]any{"type": "string", "enum": []string{"system", "server", "proxy", "app", "build"}, "default": "app"},
						"app_id":  map[string]any{"type": "integer", "minimum": 1, "description": "Optional resource ID for app/build logs"},
						"project": map[string]any{"type": "string", "description": "Optional exact project name filter"},
						"since":   map[string]any{"type": "integer", "description": "Optional inclusive Unix timestamp in milliseconds; defaults to one hour ago"},
						"until":   map[string]any{"type": "integer", "description": "Optional inclusive Unix timestamp in milliseconds; defaults to now"},
					}),
					mcpToolRequired("list_backup_executions", "List volume backup executions for a Surn application resource", map[string]any{
						"app_id": map[string]any{"type": "integer", "minimum": 1, "description": "Application resource ID"},
					}, "app_id"),
					mcpToolRequired("get_deployment", "Read a deployment summary and sanitized log reference", map[string]any{"id": map[string]any{"type": "integer", "minimum": 1}}, "id"),
					mcpToolRequired("trigger_deploy", "Start a deployment for an application", map[string]any{"app_id": map[string]any{"type": "integer", "minimum": 1}}, "app_id"),
					mcpTool("rollback_deployment", "Roll back an app to a prior deployment", map[string]any{"app_id": map[string]any{"type": "integer", "minimum": 1}, "deployment_id": map[string]any{"type": "integer", "minimum": 1}}),
					mcpToolRequired("list_env_keys", "List environment variable names only; never values", map[string]any{"app_id": map[string]any{"type": "integer", "minimum": 1}}, "app_id"),
					mcpTool("list_containers", "List Docker containers on the host", map[string]any{}),
					mcpToolRequired("container_action", "Start, stop, or restart a Docker container", map[string]any{
						"id":     map[string]any{"type": "string"},
						"action": map[string]any{"type": "string", "enum": []string{"start", "stop", "restart"}},
					}, "id"),
					mcpToolRequired("get_container_logs", "Read recent logs for a Docker container", map[string]any{
						"id":   map[string]any{"type": "string"},
						"tail": map[string]any{"type": "integer", "minimum": 1, "maximum": 500},
					}, "id"),
					mcpTool("list_addons", "List built-in and custom server add-ons and runtime status", map[string]any{}),
					mcpTool("list_mail_domains", "List mail domains and DNS verification status", map[string]any{}),
					mcpToolRequired("verify_mail_dns", "Verify live A, MX, SPF, DKIM, and DMARC DNS records for a mail domain", map[string]any{
						"id": map[string]any{"type": "integer", "minimum": 1},
					}, "id"),
					mcpTool("list_mailboxes", "List configured mailboxes without passwords", map[string]any{}),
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
		case "list_containers":
			listFn := s.containerHooks.List
			if listFn == nil {
				listFn = containers.List
			}
			payload, err = listFn(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
		case "container_action":
			id, _ := call.Arguments["id"].(string)
			action, _ := call.Arguments["action"].(string)
			if !containers.ValidTarget(id) || (action != "start" && action != "stop" && action != "restart") {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "valid container id and action (start|stop|restart) required"}})
				return
			}
			actFn := s.containerHooks.Action
			if actFn == nil {
				actFn = containers.Action
			}
			if err := actFn(r.Context(), id, action); err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = map[string]any{"ok": true, "id": id, "action": action}
		case "get_container_logs":
			id, _ := call.Arguments["id"].(string)
			if !containers.ValidTarget(id) {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "valid container id is required"}})
				return
			}
			tail := 100
			if t, ok := mcpInteger(call.Arguments["tail"]); ok && t >= 1 && t <= 500 {
				tail = int(t)
			}
			logsFn := s.containerHooks.Logs
			if logsFn == nil {
				logsFn = containers.Logs
			}
			out, err := logsFn(r.Context(), id, tail)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = map[string]any{"id": id, "logs": out}
		case "list_addons":
			savedMap, err := s.store.ServerAddons(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			prefix := s.mailPrefix(r.Context())
			statusFn := s.addonHooks.Status
			if statusFn == nil {
				statusFn = addons.Status
			}
			items := make([]map[string]any, 0, len(addons.Catalog))
			for _, def := range addons.Catalog {
				items = append(items, map[string]any{
					"id":      def.ID,
					"image":   def.Image,
					"enabled": savedMap[def.ID].Enabled,
					"runtime": statusFn(r.Context(), prefix, def.ID),
				})
			}
			payload = items
		case "list_mail_domains":
			domains, err := s.store.MailDomains(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = domains
		case "verify_mail_dns":
			id, ok := mcpInteger(call.Arguments["id"])
			if !ok || id < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive mail domain id is required"}})
				return
			}
			dom, err := s.store.MailDomain(r.Context(), id)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "mail domain not found"}})
				return
			}
			svc, _ := s.store.MailService(r.Context())
			host := svc.Hostname
			if host == "" {
				host = "mail." + dom.Domain
			}
			serverIP := s.resolveMailServerIP(r.Context())
			var recs []surnmail.DNSRecord
			var verified bool
			if s.mailHooks.VerifyDNS != nil {
				recs, verified = s.mailHooks.VerifyDNS(r.Context(), dom.Domain, host, dom.DKIMSelector, dom.DKIMPublicKey, serverIP)
			} else {
				recs, verified = surnmail.VerifyDomainDNS(r.Context(), nil, dom.Domain, host, dom.DKIMSelector, dom.DKIMPublicKey, serverIP)
			}
			_ = s.store.SetMailDomainVerified(r.Context(), id, verified)
			payload = map[string]any{"domain": dom.Domain, "verified": verified, "records": recs}
		case "list_mailboxes":
			boxes, err := s.store.MailMailboxes(r.Context())
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = boxes
		case "get_deployment":
			id, ok := mcpInteger(call.Arguments["id"])
			if !ok || id < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive deployment id is required"}})
				return
			}
			d, err := s.store.Deployment(r.Context(), id)
			switch {
			case errors.Is(err, store.ErrNotFound):
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "deployment not found"}})
				return
			case err != nil:
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = d
		case "trigger_deploy":
			appID, ok := mcpInteger(call.Arguments["app_id"])
			if !ok || appID < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive application resource ID is required"}})
				return
			}
			if _, err := s.store.App(r.Context(), appID); errors.Is(err, store.ErrNotFound) {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "application resource not found"}})
				return
			} else if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			d, err := s.deploys.Deploy(r.Context(), appID)
			if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = d
		case "rollback_deployment":
			appID, appOK := mcpInteger(call.Arguments["app_id"])
			deploymentID, depOK := mcpInteger(call.Arguments["deployment_id"])
			if !appOK || !depOK || appID < 1 || deploymentID < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "positive application resource ID and deployment ID are required"}})
				return
			}
			if _, err := s.store.App(r.Context(), appID); errors.Is(err, store.ErrNotFound) {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "application resource not found"}})
				return
			} else if err != nil {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			d, err := s.deploys.Rollback(r.Context(), appID, deploymentID)
			switch {
			case errors.Is(err, store.ErrNotFound):
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "deployment not found"}})
				return
			case errors.Is(err, store.ErrCannotRollback):
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "deployment cannot be rolled back to"}})
				return
			case err != nil:
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			payload = d
		case "list_env_keys":
			appID, ok := mcpInteger(call.Arguments["app_id"])
			if !ok || appID < 1 {
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "a positive application resource ID is required"}})
				return
			}
			list, err := s.store.AppVariables(r.Context(), appID)
			switch {
			case errors.Is(err, store.ErrNotFound):
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32004, Message: "application resource not found"}})
				return
			case err != nil:
				writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32603, Message: err.Error()}})
				return
			}
			names := make([]string, 0, len(list))
			for _, v := range list {
				names = append(names, v.Name)
			}
			payload = names
		default:
			writeJSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: req.ID, Error: &mcpRPCError{Code: -32602, Message: "unknown tool"}})
			return
		}
		raw, _ := json.Marshal(payload)
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result:  mcpCallResult{Content: []map[string]any{{"type": "text", "text": string(raw)}}, StructuredContent: mcpStructuredContent(call.Name, payload)},
		})
	default:
		writeJSON(w, http.StatusOK, mcpResponse{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error:   &mcpRPCError{Code: -32601, Message: "method not found"},
		})
	}
}

func mcpStructuredContent(tool string, payload any) any {
	switch tool {
	case "list_projects", "list_resources", "list_recent_deployments", "list_backup_executions", "list_env_keys", "list_containers", "list_addons", "list_mail_domains", "list_mailboxes":
		return map[string]any{"items": payload}
	default:
		return payload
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

func mcpToolRequired(name, description string, properties map[string]any, required ...string) map[string]any {
	tool := mcpTool(name, description, properties)
	tool["inputSchema"].(map[string]any)["required"] = required
	return tool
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

var _ = fmt.Sprintf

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
