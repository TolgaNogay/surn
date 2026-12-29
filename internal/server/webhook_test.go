package server

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"net/http"
	"strings"
	"testing"
)

func signGitHub(secret, body string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func TestWebhookConfigAndTriggers(t *testing.T) {
	c, app := newSite(t)

	r := c.do("GET", app+"/webhook", "", nil)
	c.wantStatus(r, 200)
	if r.body["enabled"] != false || r.body["token"] == "" {
		t.Fatalf("initial webhook = %s", r.raw)
	}
	if _, leaked := r.body["secret"]; leaked {
		t.Fatalf("GET /webhook must not include plaintext secret: %s", r.raw)
	}
	path, _ := r.body["path"].(string)

	secRes := c.do("GET", app+"/webhook/secret", "", nil)
	c.wantStatus(secRes, 200)
	secret, _ := secRes.body["secret"].(string)
	if len(secret) != 48 {
		t.Fatalf("unexpected secret %q", secret)
	}

	// Rejects invalid branch filter.
	c.wantStatus(c.send("PUT", app+"/webhook", values{"enabled": true, "branch": "bad branch"}), 422)

	// Enable with branch filter "main".
	c.wantStatus(c.send("PUT", app+"/webhook", values{"enabled": true, "branch": "main"}), 200)

	postPublic := func(url, body string, headers map[string]string) (int, string) {
		req, err := http.NewRequest(http.MethodPost, c.url+url, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(raw)
	}

	// Missing signature -> 401.
	code, body := postPublic(path, `{"ref":"refs/heads/main"}`, nil)
	if code != http.StatusUnauthorized {
		t.Fatalf("missing auth = %d %s", code, body)
	}

	// GitHub ping -> 200 ping.
	pingBody := `{"zen":"Keep it simple"}`
	code, body = postPublic(path, pingBody, map[string]string{
		"X-GitHub-Event":      "ping",
		"X-Hub-Signature-256": signGitHub(secret, pingBody),
	})
	if code != http.StatusOK || !strings.Contains(body, `"ping"`) {
		t.Fatalf("ping = %d %s", code, body)
	}

	// Wrong branch -> ignored.
	devBody := `{"ref":"refs/heads/dev"}`
	code, body = postPublic(path, devBody, map[string]string{
		"X-GitHub-Event":      "push",
		"X-Hub-Signature-256": signGitHub(secret, devBody),
	})
	if code != http.StatusOK || !strings.Contains(body, `"ignored"`) {
		t.Fatalf("wrong branch = %d %s", code, body)
	}

	// Matching GitHub push -> 202 queued.
	mainBody := `{"ref":"refs/heads/main"}`
	code, body = postPublic(path, mainBody, map[string]string{
		"X-GitHub-Event":      "push",
		"X-Hub-Signature-256": signGitHub(secret, mainBody),
	})
	if code != http.StatusAccepted || !strings.Contains(body, `"queued"`) {
		t.Fatalf("matching push = %d %s", code, body)
	}
	c.wantApp(app, "running", "live")

	// GitLab token also works.
	code, body = postPublic(path, mainBody, map[string]string{
		"X-Gitlab-Event": "Push Hook",
		"X-Gitlab-Token": secret,
	})
	if code != http.StatusAccepted {
		t.Fatalf("gitlab push = %d %s", code, body)
	}

	// Rotate both token and secret -> old token & secret no longer work.
	rot := c.send("POST", app+"/webhook/rotate", values{"token": true, "secret": true})
	c.wantStatus(rot, 200)
	newPath, _ := rot.body["path"].(string)
	newSecret, _ := rot.body["secret"].(string)
	if newPath == path || newSecret == secret {
		t.Fatalf("rotate did not change credentials: %s", rot.raw)
	}
	if code, _ := postPublic(path, mainBody, map[string]string{"Authorization": "Bearer " + newSecret}); code != http.StatusNotFound {
		t.Fatalf("old token = %d, want 404", code)
	}
	if code, _ := postPublic(newPath, mainBody, map[string]string{"Authorization": "Bearer " + secret}); code != http.StatusUnauthorized {
		t.Fatalf("old secret = %d, want 401", code)
	}
	if code, body := postPublic(newPath, mainBody, map[string]string{"Authorization": "Bearer " + newSecret}); code != http.StatusAccepted {
		t.Fatalf("new credentials = %d %s", code, body)
	}

	// Disabling returns 403 even with valid secret.
	c.wantStatus(c.send("PUT", app+"/webhook", values{"enabled": false, "branch": "main"}), 200)
	if code, body := postPublic(newPath, mainBody, map[string]string{"Authorization": "Bearer " + newSecret}); code != http.StatusForbidden {
		t.Fatalf("disabled webhook = %d %s", code, body)
	}
}

func TestWebhookRejectsPushWithoutKnownBranch(t *testing.T) {
	c, app := newSite(t)

	c.wantStatus(c.send("PUT", app+"/webhook", values{"enabled": true, "branch": "main"}), 200)
	cfg := c.do("GET", app+"/webhook", "", nil)
	path, _ := cfg.body["path"].(string)
	secRes := c.do("GET", app+"/webhook/secret", "", nil)
	secret, _ := secRes.body["secret"].(string)

	postSigned := func(url, body, event, signingSecret string) (int, string) {
		req, err := http.NewRequest(http.MethodPost, c.url+url, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-GitHub-Event", event)
		req.Header.Set("X-Hub-Signature-256", signGitHub(signingSecret, body))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		raw, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(raw)
	}

	if code, raw := postSigned(path, `{"ref":"refs/heads/main"}`, "push", secret); code != 202 {
		t.Fatalf("matching push = %d %s", code, raw)
	}
	if code, raw := postSigned(path, `{"zen":"no branch"}`, "push", secret); code != 200 || !strings.Contains(raw, "ignored") {
		t.Fatalf("push without branch = %d %s", code, raw)
	}
	c.wantStatus(c.send("PUT", app+"/webhook", values{"enabled": true, "branch": "*"}), 200)
	if code, raw := postSigned(path, `{"zen":"no branch"}`, "push", secret); code != 202 {
		t.Fatalf("wildcard push without branch = %d %s", code, raw)
	}

	const (
		ghTestToken  = "test-github-token"
		ghTestSecret = "test-github-webhook-secret"
	)
	gh := c.send("POST", "/api/integrations/github", values{
		"name": "GH", "apiUrl": "https://api.github.com", "token": ghTestToken, "webhookSecret": ghTestSecret,
	})
	c.wantStatus(gh, 201)
	repo := `"repository":{"clone_url":"https://github.com/ada/web.git"}`
	if code, raw := postSigned("/api/webhooks/github", `{"ref":"refs/heads/main",`+repo+`}`, "push", ghTestSecret); code != 202 || !strings.Contains(raw, `"triggered":1`) {
		t.Fatalf("github matching push = %d %s", code, raw)
	}
	if code, raw := postSigned("/api/webhooks/github", `{`+repo+`}`, "push", ghTestSecret); code != 202 || !strings.Contains(raw, `"triggered":0`) {
		t.Fatalf("github push without branch = %d %s", code, raw)
	}
}
