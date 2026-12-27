package mail

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/rsa"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"math/big"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/shirou/gopsutil/v4/disk"
)

const (
	StalwartImage  = "stalwartlabs/stalwart:v0.12.2"
	RoundcubeImage = "roundcube/roundcubemail:latest"
)

type DNSRecord struct {
	Type     string `json:"type"`
	Host     string `json:"host"`
	Value    string `json:"value"`
	Priority int    `json:"priority,omitempty"`
	Verified bool   `json:"verified"`
}

type DiskInfo struct {
	TotalMB     uint64  `json:"totalMb"`
	FreeMB      uint64  `json:"freeMb"`
	UsedPercent float64 `json:"usedPercent"`
}

type Resolver interface {
	LookupHost(ctx context.Context, host string) ([]string, error)
	LookupMX(ctx context.Context, name string) ([]*net.MX, error)
	LookupTXT(ctx context.Context, name string) ([]string, error)
}

// GenerateDKIM creates a 2048-bit RSA keypair for DKIM signing.
func GenerateDKIM() (pubBase64 string, privPEM []byte, err error) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return "", nil, err
	}
	pubDER, err := x509.MarshalPKIXPublicKey(&key.PublicKey)
	if err != nil {
		return "", nil, err
	}
	privDER := x509.MarshalPKCS1PrivateKey(key)
	privPEM = pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: privDER})
	return base64.StdEncoding.EncodeToString(pubDER), privPEM, nil
}

// ExpectedRecords builds the DNS records a user needs in Cloudflare or any DNS provider.
func ExpectedRecords(domain, mailHost, selector, pubKey, serverIP string) []DNSRecord {
	if mailHost == "" {
		mailHost = "mail." + domain
	}
	if selector == "" {
		selector = "surn"
	}
	ipTarget := serverIP
	if ipTarget == "" {
		ipTarget = "<SERVER_IP>"
	}
	return []DNSRecord{
		{Type: "A", Host: mailHost, Value: ipTarget},
		{Type: "MX", Host: domain, Value: mailHost, Priority: 10},
		{Type: "TXT", Host: domain, Value: "v=spf1 mx a ~all"},
		{Type: "TXT", Host: selector + "._domainkey." + domain, Value: "v=DKIM1; k=rsa; p=" + pubKey},
		{Type: "TXT", Host: "_dmarc." + domain, Value: "v=DMARC1; p=quarantine; rua=mailto:postmaster@" + domain},
	}
}

// VerifyDomainDNS checks live A, MX, SPF, DKIM, and DMARC records for a domain.
func VerifyDomainDNS(ctx context.Context, r Resolver, domain, mailHost, selector, pubKey, serverIP string) ([]DNSRecord, bool) {
	if r == nil {
		recs, ok := verifyWithResolver(ctx, net.DefaultResolver, domain, mailHost, selector, pubKey, serverIP)
		if ok {
			return recs, true
		}
		// Fall back to Cloudflare public DNS so freshly added records verify without waiting for local negative cache.
		cf := &net.Resolver{
			PreferGo: true,
			Dial: func(ctx context.Context, network, address string) (net.Conn, error) {
				var d net.Dialer
				return d.DialContext(ctx, "udp", "1.1.1.1:53")
			},
		}
		return verifyWithResolver(ctx, cf, domain, mailHost, selector, pubKey, serverIP)
	}
	return verifyWithResolver(ctx, r, domain, mailHost, selector, pubKey, serverIP)
}

func verifyWithResolver(ctx context.Context, r Resolver, domain, mailHost, selector, pubKey, serverIP string) ([]DNSRecord, bool) {
	recs := ExpectedRecords(domain, mailHost, selector, pubKey, serverIP)

	// 1. A record for mailHost
	if ips, err := r.LookupHost(ctx, recs[0].Host); err == nil && len(ips) > 0 {
		if serverIP == "" {
			recs[0].Verified = true
		} else {
			for _, ip := range ips {
				if ip == serverIP {
					recs[0].Verified = true
					break
				}
			}
		}
	}

	// 2. MX record for domain
	if mxs, err := r.LookupMX(ctx, domain); err == nil {
		want := strings.TrimSuffix(strings.ToLower(recs[0].Host), ".")
		for _, mx := range mxs {
			got := strings.TrimSuffix(strings.ToLower(mx.Host), ".")
			if got == want {
				recs[1].Verified = true
				break
			}
		}
	}

	// 3. SPF TXT record
	if txts, err := r.LookupTXT(ctx, domain); err == nil {
		for _, txt := range txts {
			if strings.Contains(strings.ToLower(txt), "v=spf1") {
				recs[2].Verified = true
				break
			}
		}
	}

	// 4. DKIM TXT record
	if txts, err := r.LookupTXT(ctx, recs[3].Host); err == nil {
		for _, txt := range txts {
			if strings.Contains(txt, pubKey) {
				recs[3].Verified = true
				break
			}
		}
	}

	// 5. DMARC TXT record
	if txts, err := r.LookupTXT(ctx, recs[4].Host); err == nil {
		for _, txt := range txts {
			if strings.Contains(strings.ToLower(txt), "v=dmarc1") {
				recs[4].Verified = true
				break
			}
		}
	}

	allOK := recs[0].Verified && recs[1].Verified && recs[2].Verified && recs[3].Verified && recs[4].Verified
	return recs, allOK
}

// DiskStats returns disk capacity and free space in MB for path.
func DiskStats(path string) DiskInfo {
	if path == "" {
		path = "/"
	}
	u, err := disk.Usage(path)
	if err != nil {
		return DiskInfo{}
	}
	return DiskInfo{
		TotalMB:     u.Total / (1024 * 1024),
		FreeMB:      u.Free / (1024 * 1024),
		UsedPercent: u.UsedPercent,
	}
}

// CheckPort25 tests whether outbound port 25 is reachable from this host.
func CheckPort25(ctx context.Context) bool {
	d := net.Dialer{Timeout: 2 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", "gmail-smtp-in.l.google.com:25")
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func mailContainer(prefix string) string      { return prefix + "-mail" }
func roundcubeContainer(prefix string) string { return prefix + "-roundcube" }
func mailNetwork(prefix string) string        { return prefix + "-mail-net" }
func mailVolume(prefix string) string         { return prefix + "-mail-data" }

func runDocker(ctx context.Context, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "docker", args...)
	var out, errBuf bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errBuf
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(errBuf.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", fmt.Errorf("docker %s: %s", args[0], msg)
	}
	return strings.TrimSpace(out.String()), nil
}

func dockerObjectMissing(message, kind, name string) bool {
	return strings.Contains(message, "No such "+kind+": "+name) ||
		strings.Contains(message, "No such object: "+name) ||
		strings.HasSuffix(message, kind+" "+name+" not found")
}

func dockerObjectExists(ctx context.Context, kind, name string) (bool, error) {
	_, err := runDocker(ctx, kind, "inspect", name)
	if err == nil {
		return true, nil
	}
	if dockerObjectMissing(err.Error(), kind, name) {
		return false, nil
	}
	return false, err
}

// StartContainers starts Stalwart Mail (and optionally Roundcube) in Docker.
func StartContainers(ctx context.Context, prefix, hostname, adminPass string, roundcube bool) (err error) {
	netName := mailNetwork(prefix)
	if exists, err := dockerObjectExists(ctx, "network", netName); err != nil {
		return err
	} else if !exists {
		if _, err := runDocker(ctx, "network", "create", netName); err != nil {
			return err
		}
	}

	mName := mailContainer(prefix)
	rcName := roundcubeContainer(prefix)
	// A failed reconfiguration must not leave a half-working mail stack behind.
	// The persistent Stalwart volume is deliberately preserved for the next try.
	defer func() {
		if err == nil {
			return
		}
		for _, name := range []string{mName, rcName} {
			_, _ = runDocker(context.WithoutCancel(ctx), "rm", "-f", name)
		}
	}()
	if exists, err := dockerObjectExists(ctx, "container", mName); err != nil {
		return err
	} else if exists {
		if _, err := runDocker(ctx, "rm", "-f", mName); err != nil {
			return err
		}
	}

	args := []string{
		"create",
		"--name", mName,
		"--hostname", hostname,
		"--network", netName,
		"--network-alias", "mail",
		"--restart", "unless-stopped",
		"-p", "25:25",
		"-p", "465:465",
		"-p", "587:587",
		"-p", "993:993",
		"-p", "127.0.0.1:18080:8080",
		"-v", mailVolume(prefix) + ":/opt/stalwart",
		StalwartImage,
	}
	if _, err := runDocker(ctx, args...); err != nil {
		return err
	}

	cfgDir, err := os.MkdirTemp("", "stalwart-cfg-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.RemoveAll(cfgDir) }()

	etcDir := filepath.Join(cfgDir, "etc")
	if err := os.MkdirAll(etcDir, 0o755); err != nil {
		return err
	}
	cfgPath := filepath.Join(etcDir, "config.toml")

	cfgContent := fmt.Sprintf(`[server]
hostname = %q

[server.listener.smtp]
bind = "[::]:25"
protocol = "smtp"

[server.listener.submission]
bind = "[::]:587"
protocol = "smtp"

[server.listener.submissions]
bind = "[::]:465"
protocol = "smtp"
tls.implicit = true

[server.listener.imap]
bind = "[::]:143"
protocol = "imap"

[server.listener.imaptls]
bind = "[::]:993"
protocol = "imap"
tls.implicit = true

[server.listener.http]
protocol = "http"
bind = "[::]:8080"

[storage]
data = "rocksdb"
fts = "rocksdb"
blob = "rocksdb"
lookup = "rocksdb"
directory = "internal"

[store.rocksdb]
type = "rocksdb"
path = "/opt/stalwart/data"
compression = "lz4"

[directory.internal]
type = "internal"
store = "rocksdb"

[tracer.log]
type = "log"
level = "info"
path = "/opt/stalwart/logs"
prefix = "stalwart.log"
rotate = "daily"
ansi = false
enable = true

[tracer.stdout]
type = "stdout"
level = "info"
enable = true
ansi = false

[certificate.default]
cert = "file:///opt/stalwart/etc/cert.pem"
private-key = "file:///opt/stalwart/etc/key.pem"
default = true

[session.auth]
mechanisms = ["plain", "login"]

[imap.auth]
allow-plain-text = true

[authentication.fallback-admin]
user = "admin"
secret = %q
`, hostname, adminPass)

	if err := os.WriteFile(cfgPath, []byte(cfgContent), 0o644); err != nil {
		return err
	}
	certPEM, keyPEM, err := generateSelfSignedCert(hostname)
	if err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(etcDir, "cert.pem"), certPEM, 0o644); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(etcDir, "key.pem"), keyPEM, 0o600); err != nil {
		return err
	}

	if _, err := runDocker(ctx, "cp", etcDir, mName+":/opt/stalwart/"); err != nil {
		return err
	}
	if _, err := runDocker(ctx, "start", mName); err != nil {
		return err
	}

	if exists, err := dockerObjectExists(ctx, "container", rcName); err != nil {
		return err
	} else if exists {
		if _, err := runDocker(ctx, "rm", "-f", rcName); err != nil {
			return err
		}
	}
	if roundcube {
		rcInit := `mkdir -p /var/www/html/config && cat <<'EOF' > /var/www/html/config/config.inc.php
<?php
$config['plugins'] = [];
$config['log_driver'] = 'stdout';
$config['zipdownload_selection'] = true;
$config['des_key'] = 'surn-roundcube-key-change-me!';
$config['enable_spellcheck'] = true;
$config['spellcheck_engine'] = 'pspell';
$config['smtp_conn_options'] = ['ssl' => ['verify_peer' => false, 'verify_peer_name' => false, 'allow_self_signed' => true]];
$config['imap_conn_options'] = ['ssl' => ['verify_peer' => false, 'verify_peer_name' => false, 'allow_self_signed' => true]];
include(__DIR__ . '/config.docker.inc.php');
EOF
exec /docker-entrypoint.sh apache2-foreground`
		rcArgs := []string{
			"run", "-d",
			"--name", rcName,
			"--network", netName,
			"--restart", "unless-stopped",
			"--entrypoint", "sh",
			"-e", "ROUNDCUBEMAIL_DEFAULT_HOST=mail",
			"-e", "ROUNDCUBEMAIL_DEFAULT_PORT=143",
			"-e", "ROUNDCUBEMAIL_SMTP_SERVER=tls://mail",
			"-e", "ROUNDCUBEMAIL_SMTP_PORT=587",
			RoundcubeImage,
			"-c", rcInit,
		}
		if _, err := runDocker(ctx, rcArgs...); err != nil {
			return err
		}
	}
	return nil
}

func generateSelfSignedCert(hostname string) ([]byte, []byte, error) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, nil, err
	}
	serial, err := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 62))
	if err != nil {
		return nil, nil, err
	}
	now := time.Now()
	tmpl := &x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: hostname},
		NotBefore:    now.Add(-time.Hour),
		NotAfter:     now.Add(10 * 365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{hostname, "mail", "localhost"},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		return nil, nil, err
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(key)})
	return certPEM, keyPEM, nil
}

// StopAndClean stops mail/roundcube containers and optionally removes their data volume and network.
func StopAndClean(ctx context.Context, prefix string, purge bool) error {
	for _, name := range []string{mailContainer(prefix), roundcubeContainer(prefix)} {
		if exists, err := dockerObjectExists(ctx, "container", name); err != nil {
			return err
		} else if exists {
			if _, err := runDocker(ctx, "rm", "-f", name); err != nil {
				return err
			}
		}
	}
	if purge {
		if exists, err := dockerObjectExists(ctx, "volume", mailVolume(prefix)); err != nil {
			return err
		} else if exists {
			if _, err := runDocker(ctx, "volume", "rm", mailVolume(prefix)); err != nil {
				return err
			}
		}
		if exists, err := dockerObjectExists(ctx, "network", mailNetwork(prefix)); err != nil {
			return err
		} else if exists {
			if _, err := runDocker(ctx, "network", "rm", mailNetwork(prefix)); err != nil {
				return err
			}
		}
	}
	return nil
}

// SyncDomain creates a domain principal in Stalwart's REST API.
func SyncDomain(ctx context.Context, client *http.Client, adminPass, domain string) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	payload := map[string]any{
		"type": "domain",
		"name": domain,
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:18080/api/principal", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.SetBasicAuth("admin", adminPass)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusConflict {
		return fmt.Errorf("stalwart domain status %d", resp.StatusCode)
	}
	return nil
}

// SyncDKIM installs the signing key used by the DNS record shown in Surn.
func SyncDKIM(ctx context.Context, client *http.Client, adminPass, domain, selector string, privateKey []byte) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	id := "rsa-" + domain
	values := [][2]string{
		{"signature." + id + ".algorithm", "rsa-sha256"},
		{"signature." + id + ".domain", domain},
		{"signature." + id + ".selector", selector},
		{"signature." + id + ".private-key", string(privateKey)},
		{"auth.dkim.sign.0.if", "is_local_domain('', sender_domain)"},
		{"auth.dkim.sign.0.then", "['rsa-' + sender_domain]"},
		{"auth.dkim.sign.1.else", "false"},
	}
	body, _ := json.Marshal([]any{map[string]any{"type": "insert", "assert_empty": false, "values": values}})
	for _, request := range []struct {
		method, path string
		body         []byte
	}{
		{http.MethodPost, "/api/settings", body},
		{http.MethodGet, "/api/reload", nil},
	} {
		req, err := http.NewRequestWithContext(ctx, request.method, "http://127.0.0.1:18080"+request.path, bytes.NewReader(request.body))
		if err != nil {
			return err
		}
		req.SetBasicAuth("admin", adminPass)
		if request.body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		_ = resp.Body.Close()
		if resp.StatusCode >= 300 {
			return fmt.Errorf("stalwart %s status %d", request.path, resp.StatusCode)
		}
	}
	return nil
}

func DeleteDKIM(ctx context.Context, client *http.Client, adminPass, domain string) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	body, _ := json.Marshal([]any{map[string]any{"type": "clear", "prefix": "signature.rsa-" + domain + "."}})
	for _, request := range []struct {
		method, path string
		body         []byte
	}{
		{http.MethodPost, "/api/settings", body}, {http.MethodGet, "/api/reload", nil},
	} {
		req, err := http.NewRequestWithContext(ctx, request.method, "http://127.0.0.1:18080"+request.path, bytes.NewReader(request.body))
		if err != nil {
			return err
		}
		req.SetBasicAuth("admin", adminPass)
		if request.body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := client.Do(req)
		if err != nil {
			return err
		}
		_ = resp.Body.Close()
		if resp.StatusCode >= 300 {
			return fmt.Errorf("stalwart %s status %d", request.path, resp.StatusCode)
		}
	}
	return nil
}

// SyncAccount creates or updates a mailbox principal in Stalwart's REST API.
func SyncAccount(ctx context.Context, client *http.Client, adminPass, email, fullName, password string, quotaMB int) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	quotaBytes := int64(quotaMB) * 1024 * 1024
	payload := map[string]any{
		"type":        "individual",
		"name":        email,
		"description": fullName,
		"secrets":     []string{password},
		"emails":      []string{email},
		"quota":       quotaBytes,
		"roles":       []string{"user"},
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://127.0.0.1:18080/api/principal", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.SetBasicAuth("admin", adminPass)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode == http.StatusConflict {
		return UpdateAccount(ctx, client, adminPass, email, fullName, password, quotaMB)
	}
	if resp.StatusCode >= 300 {
		return fmt.Errorf("stalwart api status %d", resp.StatusCode)
	}
	return nil
}

// UpdateAccount updates an existing mailbox principal in Stalwart's REST API.
func UpdateAccount(ctx context.Context, client *http.Client, adminPass, email, fullName, password string, quotaMB int) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	quotaBytes := int64(quotaMB) * 1024 * 1024
	actions := []map[string]any{
		{"action": "set", "field": "description", "value": fullName},
		{"action": "set", "field": "quota", "value": quotaBytes},
		{"action": "set", "field": "roles", "value": []string{"user"}},
	}
	if password != "" {
		actions = append(actions, map[string]any{
			"action": "set",
			"field":  "secrets",
			"value":  []string{password},
		})
	}
	body, _ := json.Marshal(actions)
	req, err := http.NewRequestWithContext(ctx, http.MethodPatch, "http://127.0.0.1:18080/api/principal/"+url.PathEscape(email), bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.SetBasicAuth("admin", adminPass)
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode == http.StatusNotFound && password != "" {
		return SyncAccount(ctx, client, adminPass, email, fullName, password, quotaMB)
	}
	if resp.StatusCode >= 300 {
		return fmt.Errorf("stalwart api status %d", resp.StatusCode)
	}
	return nil
}

// DeleteAccount removes a mailbox principal from Stalwart's REST API.
func DeleteAccount(ctx context.Context, client *http.Client, adminPass, email string) error {
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodDelete, "http://127.0.0.1:18080/api/principal/"+url.PathEscape(email), nil)
	if err != nil {
		return err
	}
	req.SetBasicAuth("admin", adminPass)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	_ = resp.Body.Close()
	if resp.StatusCode >= 300 && resp.StatusCode != http.StatusNotFound {
		return fmt.Errorf("stalwart api status %d", resp.StatusCode)
	}
	return nil
}
