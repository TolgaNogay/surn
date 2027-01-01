package server

import (
	"context"
	"strings"
	"testing"
	"time"

	"surn/internal/store"
)

func enableMCP(t *testing.T, c *client) {
	t.Helper()
	up := c.send("PUT", "/api/settings/advanced", values{
		"registration":              "disabled",
		"oauthPasswordRegistration": "allow",
		"destructiveConfirmation":   "two_step",
		"passkeys":                  "enabled",
		"apiAccess":                 "enabled",
		"mcpServer":                 "enabled",
		"allowedIps":                "127.0.0.0/8",
		"dnsValidation":             "enabled",
		"customDnsServers":          "",
		"allowedInternalTargets":    "",
		"localhostTargets":          "blocked",
		"navigation":                "spa",
		"anonymousTelemetry":        "enabled",
		"sponsorshipReminders":      "enabled",
		"imageStorage":              "local",
		"imageCdnUrl":               "",
		"downloadMethod":            "stream",
	})
	c.wantStatus(up, 200)
}

func mcpToolCall(c *client, tool string, args values) reply {
	c.t.Helper()
	return c.send("POST", "/mcp", values{
		"jsonrpc": "2.0", "id": 1, "method": "tools/call",
		"params": values{"name": tool, "arguments": args},
	})
}

func mcpStructured(t *testing.T, r reply, tool string) map[string]any {
	t.Helper()
	if r.status != 200 {
		t.Fatalf("%s status = %d, body %s", tool, r.status, r.raw)
	}
	if r.body["error"] != nil {
		t.Fatalf("%s returned an error: %s", tool, r.raw)
	}
	result, ok := r.body["result"].(map[string]any)
	if !ok {
		t.Fatalf("%s missing result: %s", tool, r.raw)
	}
	structured, ok := result["structuredContent"].(map[string]any)
	if !ok {
		t.Fatalf("%s missing structuredContent: %s", tool, r.raw)
	}
	return structured
}

func TestMCPDeploymentAndEnvTools(t *testing.T) {
	c, app := newSite(t)
	enableMCP(t, c)

	c.wantStatus(c.send("PUT", app+"/variables", values{"variables": []values{
		{"name": "API_KEY", "value": "mcp-secret-value"},
		{"name": "DEBUG", "value": "1"},
	}}), 204)

	envRes := mcpToolCall(c, "list_env_keys", values{"app_id": 1})
	env := mcpStructured(t, envRes, "list_env_keys")
	items, ok := env["items"].([]any)
	if !ok || len(items) != 2 || items[0] != "API_KEY" || items[1] != "DEBUG" {
		t.Fatalf("list_env_keys = %s", envRes.raw)
	}
	if strings.Contains(envRes.raw, "mcp-secret-value") {
		t.Fatalf("list_env_keys leaked a variable value: %s", envRes.raw)
	}

	firstRes := mcpToolCall(c, "trigger_deploy", values{"app_id": 1})
	first := mcpStructured(t, firstRes, "trigger_deploy")
	if first["status"] != "queued" || first["appId"] != float64(1) || first["id"] == nil {
		t.Fatalf("trigger_deploy = %s", firstRes.raw)
	}
	firstID, ok := first["id"].(float64)
	if !ok {
		t.Fatalf("trigger_deploy id = %#v", first["id"])
	}
	c.wantApp(app, "running", "live")

	deploymentRes := mcpToolCall(c, "get_deployment", values{"id": firstID})
	deployment := mcpStructured(t, deploymentRes, "get_deployment")
	if deployment["id"] != firstID || deployment["appId"] != float64(1) || deployment["status"] != "live" {
		t.Fatalf("get_deployment = %s", deploymentRes.raw)
	}

	_ = mcpStructured(t, mcpToolCall(c, "trigger_deploy", values{"app_id": 1}), "trigger_deploy")
	deadline := time.Now().Add(5 * time.Second)
	for {
		d, err := c.st.Deployment(context.Background(), int64(firstID))
		if err != nil {
			t.Fatal(err)
		}
		if d.Status == store.Superseded {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("first deployment status = %s, want superseded", d.Status)
		}
		time.Sleep(2 * time.Millisecond)
	}

	rollbackRes := mcpToolCall(c, "rollback_deployment", values{"app_id": 1, "deployment_id": firstID})
	rollback := mcpStructured(t, rollbackRes, "rollback_deployment")
	if rollback["rollbackFrom"] != firstID || rollback["status"] != "queued" {
		t.Fatalf("rollback_deployment = %s", rollbackRes.raw)
	}
	c.wantApp(app, "running", "live")

	// Missing resources are handled by each tool instead of falling through to "unknown tool".
	for _, tc := range []struct {
		tool string
		args values
	}{
		{"get_deployment", values{"id": 999}},
		{"trigger_deploy", values{"app_id": 999}},
		{"rollback_deployment", values{"app_id": 999, "deployment_id": 999}},
		{"list_env_keys", values{"app_id": 999}},
	} {
		res := mcpToolCall(c, tc.tool, tc.args)
		errBody, ok := res.body["error"].(map[string]any)
		if !ok || errBody["code"] != float64(-32004) {
			t.Fatalf("%s missing resource = %s", tc.tool, res.raw)
		}
	}
}
