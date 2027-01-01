package server

import (
	"net/http"
	"strings"
)

// access says what an authenticated caller may do. Administrator sessions and
// API keys with the admin scope have accessAdmin. Member accounts and the
// narrower API key scopes get less, so a leaked read-only key or a member
// session cannot change the panel.
type access int

const (
	accessRead access = iota
	accessDeploy
	accessWrite
	accessAdmin
)

func accessForScopes(scopes string) access {
	switch strings.TrimSpace(scopes) {
	case "admin":
		return accessAdmin
	case "write":
		return accessWrite
	case "deploy":
		return accessDeploy
	default:
		return accessRead
	}
}

func accessForRole(role string) access {
	if strings.EqualFold(strings.TrimSpace(role), "admin") {
		return accessAdmin
	}
	return accessRead
}

// allows reports whether the request is within this access level.
func (a access) allows(r *http.Request) bool {
	if a == accessAdmin {
		return true
	}
	if panelAdminPath(r.URL.Path) {
		return false
	}
	switch r.Method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	}
	switch a {
	case accessWrite:
		return true
	case accessDeploy:
		return deployPath(r)
	default:
		return false
	}
}

// panelAdminPath lists the panel administration surfaces that a read/write
// API key must not change; the admin scope is needed for them.
var panelAdminPrefixes = []string{
	"/api/settings",
	"/api/team",
	"/api/api-keys",
	"/api/sessions",
	"/api/ssh-keys",
	"/api/servers",
	"/api/update-job",
	"/api/updates",
	"/api/migrations",
	"/api/notifications",
	"/api/audit",
	"/api/integrations",
	"/api/mail",
	"/api/addons",
	"/mcp",
}

func panelAdminPath(path string) bool {
	for _, prefix := range panelAdminPrefixes {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return true
		}
	}
	return false
}

// deployPath allows a deployment-scoped API key to trigger deployments and
// app lifecycle changes, but nothing else.
func deployPath(r *http.Request) bool {
	if r.Method != http.MethodPost {
		return false
	}
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(parts) == 4 && parts[0] == "api" && parts[1] == "apps" {
		switch parts[3] {
		case "deployments", "rollback", "start", "stop":
			return true
		}
	}
	if len(parts) == 4 && parts[0] == "api" && parts[1] == "deployments" && parts[3] == "cancel" {
		return true
	}
	return false
}
