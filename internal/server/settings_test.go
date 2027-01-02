package server

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"surn/internal/backup"
	"testing"
	"time"
)

func TestGeneralSettingsAndDetect(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	s.ipDetector = func(context.Context) (string, string) {
		return "203.0.113.42", "2001:db8::42"
	}
	c.serve(s)

	// Default settings.
	r := c.do("GET", "/api/settings/general", "", nil)
	c.wantStatus(r, 200)
	if r.body["name"] != "Surn" || r.body["timezone"] != "UTC" {
		t.Fatalf("unexpected defaults: %s", r.raw)
	}

	// Field validation rejects bad URL, timezone, IPv4, IPv6.
	bad := c.send("PUT", "/api/settings/general", values{
		"panelUrl":   "ftp://invalid",
		"name":       "",
		"timezone":   "Mars/Phobos",
		"publicIpv4": "2001:db8::1",
		"publicIpv6": "192.0.2.1",
	})
	c.wantStatus(bad, 422)

	// Valid update persists cleanly.
	up := c.send("PUT", "/api/settings/general", values{
		"panelUrl":   "https://panel.example.com/",
		"name":       "Acme Cloud",
		"timezone":   "Europe/Istanbul",
		"publicIpv4": "198.51.100.10",
		"publicIpv6": "",
	})
	c.wantStatus(up, 200)
	if up.body["panelUrl"] != "https://panel.example.com" || up.body["timezone"] != "Europe/Istanbul" {
		t.Fatalf("updated = %s", up.raw)
	}

	// Detect updates public IPs and keeps panel identity fields.
	det := c.do("POST", "/api/settings/general/detect", "", nil)
	c.wantStatus(det, 200)
	if det.body["publicIpv4"] != "203.0.113.42" || det.body["publicIpv6"] != "2001:db8::42" || det.body["name"] != "Acme Cloud" {
		t.Fatalf("detected = %s", det.raw)
	}
}

func TestAdvancedSettings(t *testing.T) {
	c, _ := newSite(t)

	// Default advanced settings.
	r := c.do("GET", "/api/settings/advanced", "", nil)
	c.wantStatus(r, 200)
	if r.body["registration"] != "disabled" || r.body["localhostTargets"] != "blocked" || r.body["imageStorage"] != "local" || r.body["monitorWarningPercent"] != float64(80) || r.body["monitorCriticalPercent"] != float64(90) {
		t.Fatalf("unexpected defaults: %s", r.raw)
	}

	// Rejects malformed IP lists, targets, and CDN URL.
	bad := c.send("PUT", "/api/settings/advanced", values{
		"registration":              "disabled",
		"oauthPasswordRegistration": "allow",
		"destructiveConfirmation":   "two_step",
		"passkeys":                  "enabled",
		"apiAccess":                 "enabled",
		"mcpServer":                 "disabled",
		"allowedIps":                "not-an-ip",
		"dnsValidation":             "enabled",
		"customDnsServers":          "1.1.1.1/24",
		"allowedInternalTargets":    "http://bad.local/path",
		"localhostTargets":          "blocked",
		"navigation":                "spa",
		"anonymousTelemetry":        "enabled",
		"sponsorshipReminders":      "enabled",
		"imageStorage":              "local",
		"imageCdnUrl":               "ftp://cdn.invalid",
		"downloadMethod":            "stream",
	})
	c.wantStatus(bad, 422)

	// Valid payload persists and normalizes comma-separated lists.
	up := c.send("PUT", "/api/settings/advanced", values{
		"registration":              "enabled",
		"oauthPasswordRegistration": "oauth_only",
		"destructiveConfirmation":   "password_only",
		"passkeys":                  "disabled",
		"apiAccess":                 "enabled",
		"mcpServer":                 "enabled",
		"allowedIps":                "192.168.1.100\n10.0.0.1/8",
		"dnsValidation":             "disabled",
		"customDnsServers":          "1.1.1.1, 8.8.8.8",
		"allowedInternalTargets":    "hooks.company.local, 10.50.0.0/16",
		"localhostTargets":          "allowed",
		"navigation":                "standard",
		"anonymousTelemetry":        "disabled",
		"sponsorshipReminders":      "disabled",
		"imageStorage":              "s3",
		"imageCdnUrl":               "https://images.example.com/",
		"downloadMethod":            "presigned",
	})
	c.wantStatus(up, 200)
	if up.body["allowedIps"] != "192.168.1.100, 10.0.0.0/8" || up.body["imageCdnUrl"] != "https://images.example.com" {
		t.Fatalf("unexpected saved advanced = %s", up.raw)
	}

	custom := c.send("PUT", "/api/settings/advanced", values{
		"registration": "enabled", "oauthPasswordRegistration": "oauth_only", "destructiveConfirmation": "password_only", "passkeys": "disabled",
		"apiAccess": "enabled", "mcpServer": "enabled", "dnsValidation": "disabled", "localhostTargets": "allowed", "navigation": "standard",
		"anonymousTelemetry": "disabled", "sponsorshipReminders": "disabled", "imageStorage": "local", "downloadMethod": "stream",
		"monitorWarningPercent": 65, "monitorCriticalPercent": 85,
	})
	c.wantStatus(custom, 200)
	if custom.body["monitorWarningPercent"] != float64(65) || custom.body["monitorCriticalPercent"] != float64(85) {
		t.Fatalf("custom thresholds not persisted = %s", custom.raw)
	}

	badThresholds := c.send("PUT", "/api/settings/advanced", values{
		"registration": "enabled", "oauthPasswordRegistration": "oauth_only", "destructiveConfirmation": "password_only", "passkeys": "disabled",
		"apiAccess": "enabled", "mcpServer": "enabled", "dnsValidation": "disabled", "localhostTargets": "allowed", "navigation": "standard",
		"anonymousTelemetry": "disabled", "sponsorshipReminders": "disabled", "imageStorage": "local", "downloadMethod": "stream",
		"monitorWarningPercent": 90, "monitorCriticalPercent": 80,
	})
	c.wantStatus(badThresholds, 422)
}

func TestUpdateSettingsAndCheck(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	s.versionChecker = func(_ context.Context, channel string) (string, error) {
		if channel == "nightly" {
			return testFutureRelease + "-nightly", nil
		}
		return "0.1.0", nil
	}
	c.serve(s)

	// Default settings.
	r := c.do("GET", "/api/settings/updates", "", nil)
	c.wantStatus(r, 200)
	if r.body["channel"] != "stable" || r.body["checkFrequency"] != "0 * * * *" || r.body["upToDate"] != true {
		t.Fatalf("unexpected defaults: %s", r.raw)
	}

	// Rejects malformed cron expressions.
	bad := c.send("PUT", "/api/settings/updates", values{
		"channel":          "stable",
		"checkFrequency":   "every hour",
		"dockerRegistry":   "dockerhub",
		"automaticUpdates": "enabled",
		"updateFrequency":  "18 0 * *",
	})
	c.wantStatus(bad, 422)
	badSyntax := c.send("PUT", "/api/settings/updates", values{
		"channel":          "stable",
		"checkFrequency":   "--- * * * *",
		"dockerRegistry":   "dockerhub",
		"automaticUpdates": "enabled",
		"updateFrequency":  "18 0 * * *",
	})
	c.wantStatus(badSyntax, 422)

	// Valid save switches to nightly.
	up := c.send("PUT", "/api/settings/updates", values{
		"channel":          "nightly",
		"checkFrequency":   "*/30 * * * *",
		"dockerRegistry":   "ghcr",
		"automaticUpdates": "disabled",
		"updateFrequency":  "18 0 * * *",
	})
	c.wantStatus(up, 200)
	if up.body["channel"] != "nightly" || up.body["dockerRegistry"] != "ghcr" || up.body["checkFrequency"] != "*/30 * * * *" {
		t.Fatalf("updated = %s", up.raw)
	}

	// Check now sees new version on nightly.
	chk := c.do("POST", "/api/settings/updates/check", "", nil)
	c.wantStatus(chk, 200)
	if chk.body["latestVersion"] != testFutureRelease+"-nightly" || chk.body["upToDate"] != false {
		t.Fatalf("checked = %s", chk.raw)
	}
}

func TestMCPEndpointGateAndTools(t *testing.T) {
	c, _ := newSite(t)

	// Disabled by default -> 404.
	off := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": 1, "method": "initialize"})
	c.wantStatus(off, 404)

	// Enable MCP + restrict AllowedIPs away from 127.0.0.1 -> 403.
	up := c.send("PUT", "/api/settings/advanced", values{
		"registration":              "disabled",
		"oauthPasswordRegistration": "allow",
		"destructiveConfirmation":   "two_step",
		"passkeys":                  "enabled",
		"apiAccess":                 "enabled",
		"mcpServer":                 "enabled",
		"allowedIps":                "203.0.113.0/24",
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
	denied := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": 1, "method": "initialize"})
	c.wantStatus(denied, 403)

	// Allow loopback CIDR -> initialize & tools/list succeed.
	up = c.send("PUT", "/api/settings/advanced", values{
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

	initRes := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": 1, "method": "initialize"})
	c.wantStatus(initRes, 200)
	infoRes := c.do("GET", "/mcp", "", nil)
	c.wantStatus(infoRes, 200)
	if infoRes.body["transport"] != "streamable-http" {
		t.Fatalf("GET /mcp = %s", infoRes.raw)
	}
	toolsRes := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
	c.wantStatus(toolsRes, 200)
	callRes := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": values{"name": "get_panel_status"}})
	c.wantStatus(callRes, 200)
	if callRes.body["result"] == nil {
		t.Fatalf("expected MCP tool result, got: %s", callRes.raw)
	}
	for id, name := range map[int]string{4: "list_resources", 5: "list_recent_deployments"} {
		result := c.send("POST", "/mcp", values{"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": values{"name": name}})
		c.wantStatus(result, 200)
		resultBody, ok := result.body["result"].(map[string]any)
		structured, structuredOK := resultBody["structuredContent"].(map[string]any)
		_, itemsOK := structured["items"]
		if !ok || !structuredOK || !itemsOK {
			t.Errorf("%s returned non-object structured content: %s", name, result.raw)
		}
	}
}

func TestScanningSettings(t *testing.T) {
	c, _ := newSite(t)

	r := c.do("GET", "/api/settings/scanning", "", nil)
	c.wantStatus(r, 200)
	if r.body["blockDeploys"] != "off" || r.body["onError"] != "deploy" || r.body["countMedium"] != "no" {
		t.Fatalf("unexpected defaults: %s", r.raw)
	}

	bad := c.send("PUT", "/api/settings/scanning", values{
		"blockDeploys": "maybe",
		"onError":      "skip",
		"countMedium":  "all",
	})
	c.wantStatus(bad, 422)

	up := c.send("PUT", "/api/settings/scanning", values{
		"blockDeploys": "strict",
		"onError":      "block",
		"countMedium":  "yes",
	})
	c.wantStatus(up, 200)
	if up.body["blockDeploys"] != "strict" || up.body["onError"] != "block" || up.body["countMedium"] != "yes" {
		t.Fatalf("updated = %s", up.raw)
	}
}

func TestAuthenticationSettingsAndOAuthProviders(t *testing.T) {
	c, _ := newSite(t)

	// Default returns policy false and 11 providers.
	r := c.do("GET", "/api/settings/authentication", "", nil)
	c.wantStatus(r, 200)
	list, _ := r.body["providers"].([]any)
	if len(list) != 11 {
		t.Fatalf("expected 11 providers, got %d (%s)", len(list), r.raw)
	}

	// Global password disable toggle saves.
	pol := c.send("PUT", "/api/settings/authentication", values{"disablePasswordOnOAuth": true})
	c.wantStatus(pol, 200)
	if pol.body["disablePasswordOnOAuth"] != true {
		t.Fatalf("policy = %s", pol.raw)
	}

	// Enabling OIDC without ClientID / ClientSecret / IssuerURL fails 422.
	bad := c.send("PUT", "/api/settings/authentication/oidc", values{
		"enabled":         true,
		"clientId":        "",
		"clientSecret":    "",
		"extraUrl":        "",
		"clockSkew":       60,
		"allowCreate":     true,
		"usePkce":         true,
		"requireVerified": true,
	})
	c.wantStatus(bad, 422)

	// Save valid GitHub provider with secret sealing + reveal.
	gh := c.send("PUT", "/api/settings/authentication/github", values{
		"enabled":         true,
		"clientId":        "gh-client-1",
		"clientSecret":    "gh-super-secret",
		"requireVerified": true,
	})
	c.wantStatus(gh, 200)
	if gh.body["enabled"] != true || gh.body["hasSecret"] != true {
		t.Fatalf("github = %s", gh.raw)
	}

	sec := c.do("GET", "/api/settings/authentication/github/secret", "", nil)
	c.wantStatus(sec, 200)
	if sec.body["clientSecret"] != "gh-super-secret" {
		t.Fatalf("secret = %s", sec.raw)
	}

	// Updating GitHub without resending clientSecret preserves sealed secret.
	gh2 := c.send("PUT", "/api/settings/authentication/github", values{
		"enabled":         false,
		"clientId":        "gh-client-2",
		"requireVerified": true,
	})
	c.wantStatus(gh2, 200)
	if gh2.body["hasSecret"] != true || gh2.body["enabled"] != false {
		t.Fatalf("github disabled = %s", gh2.raw)
	}
}

func TestOAuthPublicProvidersAndFlow(t *testing.T) {
	c, _ := newSite(t)
	me := c.do("GET", "/api/me", "", nil)
	c.wantStatus(me, 200)
	adminEmail, _ := me.body["email"].(string)

	var seenChallenge, seenVerifier string
	var idpURL string
	idp := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			_ = json.NewEncoder(w).Encode(map[string]string{
				"authorization_endpoint": idpURL + "/authorize",
				"token_endpoint":         idpURL + "/token",
				"userinfo_endpoint":      idpURL + "/userinfo",
			})
		case "/token":
			if err := r.ParseForm(); err != nil {
				http.Error(w, err.Error(), 400)
				return
			}
			seenVerifier = r.FormValue("code_verifier")
			if r.FormValue("client_id") != "surn-oidc" || r.FormValue("client_secret") != "sec-123" || r.FormValue("code") != "good-code" {
				http.Error(w, "bad token req", 401)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]string{"access_token": "tok-abc"})
		case "/userinfo":
			if r.Header.Get("Authorization") != "Bearer tok-abc" {
				http.Error(w, "unauthorized", 401)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"email": adminEmail, "email_verified": true})
		default:
			http.NotFound(w, r)
		}
	}))
	defer idp.Close()
	idpURL = idp.URL

	cfg := c.send("PUT", "/api/settings/authentication/oidc", values{
		"enabled":         true,
		"clientId":        "surn-oidc",
		"clientSecret":    "sec-123",
		"extraUrl":        idp.URL,
		"scopes":          "openid email profile",
		"clockSkew":       60,
		"buttonLabel":     "SSO Login",
		"allowCreate":     true,
		"usePkce":         true,
		"requireVerified": true,
	})
	c.wantStatus(cfg, 200)

	// Unauthenticated visitor sees public OIDC provider without secrets.
	jar, _ := cookiejar.New(nil)
	browser := &http.Client{
		Jar:           jar,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	pubResp, err := browser.Get(c.url + "/api/auth/providers")
	if err != nil {
		t.Fatal(err)
	}
	defer pubResp.Body.Close()
	var pubBody struct {
		Providers []map[string]string `json:"providers"`
	}
	if err := json.NewDecoder(pubResp.Body).Decode(&pubBody); err != nil {
		t.Fatal(err)
	}
	if len(pubBody.Providers) != 1 || pubBody.Providers[0]["provider"] != "oidc" || pubBody.Providers[0]["buttonLabel"] != "SSO Login" {
		t.Fatalf("unexpected public providers: %+v", pubBody)
	}

	// Start OAuth redirect sets state cookie and PKCE challenge.
	startResp, err := browser.Get(c.url + "/auth/oidc")
	if err != nil {
		t.Fatal(err)
	}
	startResp.Body.Close()
	if startResp.StatusCode != 302 {
		t.Fatalf("start status = %d", startResp.StatusCode)
	}
	loc, err := url.Parse(startResp.Header.Get("Location"))
	if err != nil {
		t.Fatal(err)
	}
	state := loc.Query().Get("state")
	seenChallenge = loc.Query().Get("code_challenge")
	if state == "" || seenChallenge == "" || loc.Query().Get("code_challenge_method") != "S256" {
		t.Fatalf("unexpected redirect query: %s", loc.RawQuery)
	}

	// Callback exchanges code, verifies PKCE, starts admin session, redirects to /.
	cbResp, err := browser.Get(c.url + "/auth/oidc/callback?code=good-code&state=" + url.QueryEscape(state))
	if err != nil {
		t.Fatal(err)
	}
	cbResp.Body.Close()
	if cbResp.StatusCode != 302 || cbResp.Header.Get("Location") != "/" {
		t.Fatalf("callback status = %d loc = %q", cbResp.StatusCode, cbResp.Header.Get("Location"))
	}
	sum := sha256.Sum256([]byte(seenVerifier))
	if base64.RawURLEncoding.EncodeToString(sum[:]) != seenChallenge {
		t.Fatalf("pkce mismatch: verifier=%q challenge=%q", seenVerifier, seenChallenge)
	}

	meResp, err := browser.Get(c.url + "/api/me")
	if err != nil {
		t.Fatal(err)
	}
	meResp.Body.Close()
	if meResp.StatusCode != 200 {
		t.Fatalf("/api/me after oauth = %d", meResp.StatusCode)
	}
}

func TestTransactionalEmailSettingsAndSendTest(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	var sentTo, sentHost, sentHTML string
	var resendPayload map[string]any
	s.oauthClient = &http.Client{
		Transport: roundTripFunc(func(req *http.Request) (*http.Response, error) {
			raw, _ := io.ReadAll(req.Body)
			_ = json.Unmarshal(raw, &resendPayload)
			return &http.Response{
				StatusCode: http.StatusOK,
				Body:       io.NopCloser(strings.NewReader(`{"id":"re_test_1"}`)),
				Header:     make(http.Header),
			}, nil
		}),
	}
	s.smtpTestSender = func(_ context.Context, host string, port int, enc, ehlo string, timeoutSec int, user, pass string, from *mail.Address, to []string, subject, text, html string) error {
		sentHost = host
		sentHTML = html
		if len(to) > 0 {
			sentTo = to[0]
		}
		return nil
	}
	c.serve(s)

	// Default is none with Default SMTP profile seeded.
	r := c.do("GET", "/api/settings/email", "", nil)
	c.wantStatus(r, 200)
	if r.body["deliveryMode"] != "none" {
		t.Fatalf("defaults = %s", r.raw)
	}

	// Resend validates required key and saves encrypted API key.
	badResend := c.send("PUT", "/api/settings/email", values{
		"deliveryMode": "resend",
		"fromName":     "Surn",
		"fromAddress":  "noreply@example.com",
	})
	c.wantStatus(badResend, 422)

	okResend := c.send("PUT", "/api/settings/email", values{
		"deliveryMode": "resend",
		"fromName":     "Surn",
		"fromAddress":  "noreply@example.com",
		"resendApiKey": "re_secret_123",
	})
	c.wantStatus(okResend, 200)
	if okResend.body["hasResendKey"] != true || okResend.body["deliveryMode"] != "resend" {
		t.Fatalf("resend = %s", okResend.raw)
	}

	sec := c.do("GET", "/api/settings/email/secret?kind=resend", "", nil)
	c.wantStatus(sec, 200)
	if sec.body["secret"] != "re_secret_123" {
		t.Fatalf("resend secret = %s", sec.raw)
	}

	resendTest := c.send("POST", "/api/settings/email/test", values{"to": "ops@example.com"})
	c.wantStatus(resendTest, 204)
	if htmlStr, _ := resendPayload["html"].(string); !strings.Contains(htmlStr, "Test e-postası başarıyla ulaştı") || !strings.Contains(htmlStr, "Resend") {
		t.Fatalf("resend test missing html template: %#v", resendPayload)
	}

	// Create custom SMTP server profile, configure SMTP, and trigger Send Test.
	srv := c.send("POST", "/api/settings/email/servers", values{"name": "Mailgun"})
	c.wantStatus(srv, 201)
	activeID := srv.body["activeSmtpId"]

	okSMTP := c.send("PUT", "/api/settings/email", values{
		"deliveryMode": "smtp",
		"fromName":     "Surn",
		"fromAddress":  "noreply@example.com",
		"activeSmtpId": activeID,
		"smtp": values{
			"id":         activeID,
			"host":       "smtp.mailgun.org",
			"port":       587,
			"encryption": "starttls",
			"username":   "postmaster@example.com",
			"password":   "smtp-pass-1",
			"timeoutSec": 30,
			"ehloDomain": "panel.example.com",
		},
	})
	c.wantStatus(okSMTP, 200)

	testRes := c.send("POST", "/api/settings/email/test", values{"to": "ops@example.com"})
	c.wantStatus(testRes, 204)
	if sentHost != "smtp.mailgun.org" || sentTo != "ops@example.com" || !strings.Contains(sentHTML, "Test e-postası başarıyla ulaştı") {
		t.Fatalf("unexpected smtp send: host=%q to=%q htmlLen=%d", sentHost, sentTo, len(sentHTML))
	}
}

func TestBackupSettingsS3AndExecutions(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	var uploadedKey string
	var deletedKey string
	s.backupHooks.S3Tester = func(_ context.Context, cfg backup.S3Config) error {
		if cfg.Bucket != "surn-backups" || cfg.SecretKey != "s3-secret-1" {
			return http.ErrHandlerTimeout
		}
		return nil
	}
	s.backupHooks.S3Uploader = func(_ context.Context, _ backup.S3Config, key, _ string) error {
		uploadedKey = key
		return nil
	}
	s.backupHooks.S3Deleter = func(_ context.Context, _ backup.S3Config, key string) error {
		deletedKey = key
		return nil
	}
	c.serve(s)

	r := c.do("GET", "/api/settings/backup", "", nil)
	c.wantStatus(r, 200)
	if r.body["instanceName"] != "surn-db" || r.body["frequency"] != "0 0 * * *" {
		t.Fatalf("unexpected backup defaults: %s", r.raw)
	}

	badCron := c.send("PUT", "/api/settings/backup", values{
		"frequency":  "not-a-cron",
		"timezone":   "UTC",
		"timeoutSec": 3600,
	})
	c.wantStatus(badCron, 422)

	saved := c.send("PUT", "/api/settings/backup", values{
		"enabled":              true,
		"frequency":            "0 */6 * * *",
		"timezone":             "Europe/Istanbul",
		"timeoutSec":           1800,
		"missingAlertAfterSec": 600,
		"backupBeforeUpdate":   false,
		"localRetention": values{
			"backupsToKeep": 5,
			"daysToKeep":    14,
			"maxStorageGb":  2,
		},
		"s3Retention": values{
			"backupsToKeep": 10,
			"daysToKeep":    30,
			"maxStorageGb":  10,
		},
	})
	c.wantStatus(saved, 200)
	if saved.body["frequency"] != "0 */6 * * *" || saved.body["backupBeforeUpdate"] != false {
		t.Fatalf("unexpected saved backup settings: %s", saved.raw)
	}

	// Save & validate S3 destination.
	s3Save := c.send("PUT", "/api/settings/backup/s3", values{
		"endpoint":       "https://s3.example.com",
		"region":         "eu-central-1",
		"bucket":         "surn-backups",
		"prefix":         "panel",
		"accessKey":      "AKIA_TEST",
		"secretKey":      "s3-secret-1",
		"forcePathStyle": true,
	})
	c.wantStatus(s3Save, 200)
	s3Val := c.send("POST", "/api/settings/backup/s3/validate", nil)
	c.wantStatus(s3Val, 200)

	sec := c.do("GET", "/api/settings/backup/s3/secret", "", nil)
	c.wantStatus(sec, 200)
	if sec.body["secret"] != "s3-secret-1" {
		t.Fatalf("unexpected s3 secret: %s", sec.raw)
	}

	// Run immediate backup and download archive.
	runRes := c.send("POST", "/api/settings/backup/run", nil)
	c.wantStatus(runRes, 200)
	if uploadedKey == "" {
		t.Fatal("expected S3 uploader to run")
	}
	execs := runRes.body["executions"].([]any)
	if len(execs) != 1 {
		t.Fatalf("expected 1 execution, got %d", len(execs))
	}
	first := execs[0].(map[string]any)
	execID := int64(first["id"].(float64))

	dl := c.do("GET", "/api/settings/backup/executions/"+strconv.FormatInt(execID, 10)+"/download", "", nil)
	c.wantStatus(dl, 200)
	if len(dl.raw) < 100 || !strings.HasPrefix(dl.raw, "SQLite format 3") {
		t.Fatalf("expected valid SQLite header in downloaded backup, got %d bytes", len(dl.raw))
	}

	// Delete then clean deleted entries.
	delRes := c.do("DELETE", "/api/settings/backup/executions/"+strconv.FormatInt(execID, 10), "", nil)
	c.wantStatus(delRes, 200)
	if deletedKey != uploadedKey {
		t.Fatalf("expected S3 key %q deleted, got %q", uploadedKey, deletedKey)
	}
	cleanRes := c.send("POST", "/api/settings/backup/executions/clean-deleted", nil)
	c.wantStatus(cleanRes, 200)
	if int(cleanRes.body["totalExecutions"].(float64)) != 0 {
		t.Fatalf("expected 0 executions after cleaning deleted, got %s", cleanRes.raw)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}
