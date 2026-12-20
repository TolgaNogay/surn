package server

import (
	"encoding/json"
	"net/http"
	"net/netip"
	"strings"

	"surn/internal/problem"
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
			"tools":           []string{"list_projects", "get_panel_status"},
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
					{
						"name":        "list_projects",
						"description": "List Surn projects and their environments",
						"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
					},
					{
						"name":        "get_panel_status",
						"description": "Read Surn general settings and server identity",
						"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
					},
				},
			},
		})
	case "tools/call":
		var call struct {
			Name string `json:"name"`
		}
		_ = json.Unmarshal(req.Params, &call)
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
