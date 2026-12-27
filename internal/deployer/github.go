package deployer

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
)

func (d *Deployer) githubAccessToken(ctx context.Context, repo string) string {
	u, err := url.Parse(strings.TrimSpace(repo))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return ""
	}
	host := strings.ToLower(u.Hostname())
	if host != "github.com" && !strings.HasSuffix(host, ".github.com") {
		return ""
	}
	list, err := d.store.GitHubIntegrations(ctx)
	if err != nil || len(list) == 0 {
		return ""
	}
	client := &http.Client{Timeout: 10 * time.Second}
	for _, gh := range list {
		raw, err := auth.Unseal(d.dataDir, "github:token", gh.SealedToken)
		if err != nil || len(raw) == 0 {
			continue
		}
		if gh.AppID != "" && strings.Contains(string(raw), "-----BEGIN") {
			if tok, err := exchangeGitHubAppToken(ctx, client, gh.APIURL, gh.AppID, gh.InstallationID, raw); err == nil && tok != "" {
				return tok
			}
			continue
		}
		return strings.TrimSpace(string(raw))
	}
	return ""
}

func signAppJWT(appID string, pemBytes []byte) (string, error) {
	block, _ := pem.Decode(pemBytes)
	if block == nil {
		return "", fmt.Errorf("invalid PEM")
	}
	var rsaKey *rsa.PrivateKey
	if k, err := x509.ParsePKCS1PrivateKey(block.Bytes); err == nil {
		rsaKey = k
	} else if k8, err := x509.ParsePKCS8PrivateKey(block.Bytes); err == nil {
		var ok bool
		rsaKey, ok = k8.(*rsa.PrivateKey)
		if !ok {
			return "", fmt.Errorf("not RSA key")
		}
	} else {
		return "", err
	}
	now := time.Now().Unix()
	h, _ := json.Marshal(map[string]string{"alg": "RS256", "typ": "JWT"})
	p, _ := json.Marshal(map[string]any{"iat": now - 60, "exp": now + 540, "iss": appID})
	in := base64.RawURLEncoding.EncodeToString(h) + "." + base64.RawURLEncoding.EncodeToString(p)
	sum := sha256.Sum256([]byte(in))
	sig, err := rsa.SignPKCS1v15(rand.Reader, rsaKey, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	return in + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func exchangeGitHubAppToken(ctx context.Context, client *http.Client, apiURL, appID, installationID string, pemBytes []byte) (string, error) {
	jwt, err := signAppJWT(appID, pemBytes)
	if err != nil {
		return "", err
	}
	if installationID == "" {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, apiURL+"/app/installations", nil)
		if err != nil {
			return "", err
		}
		req.Header.Set("Authorization", "Bearer "+jwt)
		req.Header.Set("Accept", "application/vnd.github+json")
		req.Header.Set("User-Agent", "Surn-Panel")
		resp, err := client.Do(req)
		if err != nil {
			return "", err
		}
		defer func() { _ = resp.Body.Close() }()
		var installs []struct {
			ID int64 `json:"id"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&installs); err != nil || len(installs) == 0 {
			return "", fmt.Errorf("no installations")
		}
		installationID = strconv.FormatInt(installs[0].ID, 10)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, apiURL+"/app/installations/"+url.PathEscape(installationID)+"/access_tokens", nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+jwt)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Surn-Panel")
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	var out struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&out); err != nil || out.Token == "" {
		return "", fmt.Errorf("no token")
	}
	return out.Token, nil
}

// gitCredentials uses the exact configured HTTPS origin, including its port.
func (d *Deployer) gitCredentials(ctx context.Context, repo string) (string, string) {
	u, err := url.Parse(repo)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host == "" {
		return "", ""
	}
	origin := "https://" + strings.ToLower(u.Host)
	c, err := d.store.GitCredentials(ctx, origin)
	if err != nil {
		return "x-access-token", d.githubAccessToken(ctx, repo)
	}
	token, err := auth.Unseal(d.dataDir, "git:"+c.Provider+":"+origin, c.SealedToken)
	if err != nil {
		return "", ""
	}
	return c.Account, string(token)
}
