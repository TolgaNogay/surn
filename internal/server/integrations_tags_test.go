package server

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"surn/internal/backup"
)

func TestIntegrationsAndTags(t *testing.T) {
	c, _ := newSite(t)
	s := newServer(c.st, c.deploys, c.dir, 10*time.Second)
	s.backupHooks.Client = &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/user"):
			return &http.Response{
				StatusCode: 200,
				Body:       io.NopCloser(strings.NewReader(`{"login":"tolganogay"}`)),
				Header:     make(http.Header),
			}, nil
		case strings.Contains(r.URL.Path, "/user/repos"):
			return &http.Response{
				StatusCode: 200,
				Body:       io.NopCloser(strings.NewReader(`[{"id":1,"full_name":"tolganogay/surn","private":true,"default_branch":"main","clone_url":"https://github.com/tolganogay/surn.git","ssh_url":"git@github.com:tolganogay/surn.git"}]`)),
				Header:     make(http.Header),
			}, nil
		default:
			return &http.Response{StatusCode: 404, Body: io.NopCloser(strings.NewReader("")), Header: make(http.Header)}, nil
		}
	})}
	s.backupHooks.S3Tester = func(_ context.Context, cfg backup.S3Config) error {
		if cfg.Bucket != "surn-backups" {
			return fmt.Errorf("unexpected bucket %s", cfg.Bucket)
		}
		return nil
	}

	c.serve(s)

	// 1. GitHub integration lifecycle + manifest prepare
	prep := c.send("POST", "/api/integrations/github/manifest/prepare", values{"name": "surn-prod"})
	c.wantStatus(prep, 200)
	if prep.body["actionUrl"] != "https://github.com/settings/apps/new" || !strings.Contains(fmt.Sprintf("%v", prep.body["manifest"]), "surn-prod") {
		t.Fatalf("unexpected manifest prepare: %s", prep.raw)
	}

	ghList := c.do("GET", "/api/integrations/github", "", nil)
	c.wantStatus(ghList, 200)
	if ghList.body["oauthConfigured"] != false {
		t.Fatalf("expected oauthConfigured=false, got %s", ghList.raw)
	}

	gh := c.send("POST", "/api/integrations/github", values{
		"name":   "Main GitHub",
		"apiUrl": "https://api.github.com",
		"token":  "ghp_test_token_123",
	})
	c.wantStatus(gh, 201)
	ghID := fmt.Sprintf("%v", gh.body["id"])

	testRes := c.do("POST", "/api/integrations/github/"+ghID+"/test", "", nil)
	c.wantStatus(testRes, 200)
	if testRes.body["ok"] != true || testRes.body["account"] != "tolganogay" {
		t.Fatalf("unexpected github test result: %s", testRes.raw)
	}

	reposRes := c.do("GET", "/api/integrations/github/"+ghID+"/repos", "", nil)
	c.wantStatus(reposRes, 200)
	if !strings.Contains(reposRes.raw, "tolganogay/surn") {
		t.Fatalf("expected repo in response: %s", reposRes.raw)
	}
	c.wantStatus(c.do("DELETE", "/api/integrations/github/"+ghID, "", nil), 204)

	// 2. Storage integration lifecycle
	st := c.send("POST", "/api/integrations/storage", values{
		"name":           "Cloudflare R2",
		"provider":       "r2",
		"endpoint":       "https://r2.example.com",
		"region":         "auto",
		"bucket":         "surn-backups",
		"accessKey":      "AKIA123",
		"secretKey":      "SECRET456",
		"forcePathStyle": true,
	})
	c.wantStatus(st, 201)
	stID := fmt.Sprintf("%v", st.body["id"])

	valRes := c.do("POST", "/api/integrations/storage/"+stID+"/validate", "", nil)
	c.wantStatus(valRes, 200)
	if valRes.body["validated"] != true {
		t.Fatalf("expected validated=true, got %s", valRes.raw)
	}
	c.wantStatus(c.do("DELETE", "/api/integrations/storage/"+stID, "", nil), 204)

	// 3. Tags lifecycle & resource assignment
	tg := c.send("POST", "/api/tags", values{"name": "production", "color": "emerald"})
	c.wantStatus(tg, 201)
	tgID := fmt.Sprintf("%v", tg.body["id"])

	c.wantStatus(c.send("PUT", "/api/tags/"+tgID+"/resources", values{
		"resources": []values{{"resourceType": "project", "resourceId": 1}},
	}), 204)

	tagsList := c.do("GET", "/api/tags", "", nil)
	c.wantStatus(tagsList, 200)
	if !strings.Contains(tagsList.raw, `"resourceType":"project"`) {
		t.Fatalf("expected assigned project in tags overview: %s", tagsList.raw)
	}
	c.wantStatus(c.do("DELETE", "/api/tags/"+tgID, "", nil), 204)

	// 4. GitHub push webhook triggers matching app deploy
	ghHook := c.send("POST", "/api/integrations/github", values{
		"name":          "Webhook GH",
		"apiUrl":        "https://api.github.com",
		"token":         "ghp_hook_token",
		"webhookSecret": "gh_secret_abc",
	})
	c.wantStatus(ghHook, 201)
	hookApp := c.send("POST", "/api/environments/1/apps", values{
		"name":       "hook-app",
		"sourceType": "git",
		"repo":       "https://github.com/tolganogay/hook-demo.git",
		"branch":     "main",
		"port":       3000,
	})
	c.wantStatus(hookApp, 201)

	pushPayload := `{"ref":"refs/heads/main","repository":{"clone_url":"https://github.com/tolganogay/hook-demo.git"}}`
	mac := hmac.New(sha256.New, []byte("gh_secret_abc"))
	mac.Write([]byte(pushPayload))
	sig := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	whReq, _ := http.NewRequest(http.MethodPost, c.url+"/api/webhooks/github", strings.NewReader(pushPayload))
	whReq.Header.Set("X-GitHub-Event", "push")
	whReq.Header.Set("X-Hub-Signature-256", sig)
	whResp, err := (&http.Client{}).Do(whReq)
	if err != nil {
		t.Fatal(err)
	}
	whRaw, _ := io.ReadAll(whResp.Body)
	_ = whResp.Body.Close()
	if whResp.StatusCode != 202 {
		t.Fatalf("expected 202 from github webhook, got %d: %s", whResp.StatusCode, string(whRaw))
	}
	var whJSON map[string]any
	_ = json.Unmarshal(whRaw, &whJSON)
	if trig, _ := whJSON["triggered"].(float64); trig != 1 {
		t.Fatalf("expected triggered=1, got %s", string(whRaw))
	}

	// 5. Apply storage integration to backup S3 settings
	st2 := c.send("POST", "/api/integrations/storage", values{
		"name":           "Backup R2",
		"provider":       "r2",
		"endpoint":       "https://r2.example.com",
		"region":         "auto",
		"bucket":         "surn-backups",
		"accessKey":      "AKIA999",
		"secretKey":      "SEC999",
		"forcePathStyle": true,
	})
	c.wantStatus(st2, 201)
	st2ID := fmt.Sprintf("%v", st2.body["id"])
	c.wantStatus(c.do("POST", "/api/integrations/storage/"+st2ID+"/validate", "", nil), 200)
	applied := c.do("POST", "/api/settings/backup/s3/from-integration/"+st2ID, "", nil)
	c.wantStatus(applied, 200)
	if !strings.Contains(applied.raw, "surn-backups") {
		t.Fatalf("expected applied S3 bucket in backup view: %s", applied.raw)
	}
}
