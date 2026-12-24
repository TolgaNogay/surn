package cloudflare

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	surnmail "surn/internal/mail"
)

const defaultBaseURL = "https://api.cloudflare.com/client/v4"

type RecordInput struct {
	Type     string
	Name     string
	Content  string
	Priority *int
	Proxied  *bool
	TTL      int
}

type SyncResult struct {
	ZoneID  string `json:"zoneId"`
	Created int    `json:"created"`
	Updated int    `json:"updated"`
}

type apiEnvelope[T any] struct {
	Success bool `json:"success"`
	Errors  []struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"errors"`
	Result T `json:"result"`
}

type zoneItem struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type dnsRecord struct {
	ID       string `json:"id"`
	Type     string `json:"type"`
	Name     string `json:"name"`
	Content  string `json:"content"`
	Priority *int   `json:"priority,omitempty"`
	Proxied  bool   `json:"proxied"`
	TTL      int    `json:"ttl"`
}

// VerifyToken checks that a Cloudflare API token is active.
func VerifyToken(ctx context.Context, client *http.Client, baseURL, token string) error {
	var out struct {
		Status string `json:"status"`
	}
	if err := doJSON(ctx, client, baseURL, token, http.MethodGet, "/user/tokens/verify", nil, &out); err != nil {
		return err
	}
	if out.Status != "" && !strings.EqualFold(out.Status, "active") {
		return fmt.Errorf("cloudflare token status %q", out.Status)
	}
	return nil
}

// FindZoneID resolves the active Cloudflare zone ID for domain or any parent domain.
func FindZoneID(ctx context.Context, client *http.Client, baseURL, token, domain string) (string, error) {
	clean := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(domain)), ".")
	parts := strings.Split(clean, ".")
	for i := 0; i <= len(parts)-2; i++ {
		candidate := strings.Join(parts[i:], ".")
		var zones []zoneItem
		path := "/zones?name=" + url.QueryEscape(candidate) + "&status=active"
		if err := doJSON(ctx, client, baseURL, token, http.MethodGet, path, nil, &zones); err != nil {
			return "", err
		}
		if len(zones) > 0 {
			return zones[0].ID, nil
		}
	}
	return "", fmt.Errorf("cloudflare zone not found for %s", clean)
}

// UpsertRecord creates or updates a DNS record in the given Cloudflare zone.
func UpsertRecord(ctx context.Context, client *http.Client, baseURL, token, zoneID string, rec RecordInput) (updated bool, err error) {
	name := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(rec.Name)), ".")
	recType := strings.ToUpper(strings.TrimSpace(rec.Type))
	path := fmt.Sprintf("/zones/%s/dns_records?type=%s&name=%s", url.PathEscape(zoneID), url.QueryEscape(recType), url.QueryEscape(name))

	var existing []dnsRecord
	if err := doJSON(ctx, client, baseURL, token, http.MethodGet, path, nil, &existing); err != nil {
		return false, err
	}

	match := findMatchingRecord(existing, recType, rec.Content)
	ttl := rec.TTL
	if ttl <= 0 {
		ttl = 300
	}
	payload := map[string]any{
		"type":    recType,
		"name":    name,
		"content": rec.Content,
		"ttl":     ttl,
	}
	if rec.Priority != nil {
		payload["priority"] = *rec.Priority
	}
	if rec.Proxied != nil {
		payload["proxied"] = *rec.Proxied
	}

	var saved dnsRecord
	if match != nil {
		putPath := fmt.Sprintf("/zones/%s/dns_records/%s", url.PathEscape(zoneID), url.PathEscape(match.ID))
		if err := doJSON(ctx, client, baseURL, token, http.MethodPut, putPath, payload, &saved); err != nil {
			return false, err
		}
		return true, nil
	}
	postPath := fmt.Sprintf("/zones/%s/dns_records", url.PathEscape(zoneID))
	if err := doJSON(ctx, client, baseURL, token, http.MethodPost, postPath, payload, &saved); err != nil {
		return false, err
	}
	return false, nil
}

// SyncMailDNS pushes all expected mail DNS records (A, MX, SPF, DKIM, DMARC) to Cloudflare.
func SyncMailDNS(ctx context.Context, client *http.Client, baseURL, token, domain string, records []surnmail.DNSRecord) (SyncResult, error) {
	zoneID, err := FindZoneID(ctx, client, baseURL, token, domain)
	if err != nil {
		return SyncResult{}, err
	}
	res := SyncResult{ZoneID: zoneID}
	dnsOnly := false
	for _, r := range records {
		if r.Type == "A" && (r.Value == "" || r.Value == "<SERVER_IP>") {
			continue
		}
		in := RecordInput{
			Type:    r.Type,
			Name:    r.Host,
			Content: r.Value,
			TTL:     300,
		}
		if r.Type == "A" {
			in.Proxied = &dnsOnly
		}
		if r.Type == "MX" {
			p := r.Priority
			if p == 0 {
				p = 10
			}
			in.Priority = &p
		}
		updated, err := UpsertRecord(ctx, client, baseURL, token, zoneID, in)
		if err != nil {
			return res, err
		}
		if updated {
			res.Updated++
		} else {
			res.Created++
		}
	}
	return res, nil
}

func findMatchingRecord(existing []dnsRecord, recType, wantContent string) *dnsRecord {
	if len(existing) == 0 {
		return nil
	}
	if recType != "TXT" {
		return &existing[0]
	}
	// Preserve unrelated TXT records on the same host (e.g. google-site-verification).
	prefix := ""
	lower := strings.ToLower(wantContent)
	switch {
	case strings.HasPrefix(lower, "v=spf1"):
		prefix = "v=spf1"
	case strings.HasPrefix(lower, "v=dkim1"):
		prefix = "v=dkim1"
	case strings.HasPrefix(lower, "v=dmarc1"):
		prefix = "v=dmarc1"
	}
	for i := range existing {
		c := strings.Trim(existing[i].Content, `"`)
		if c == wantContent || (prefix != "" && strings.HasPrefix(strings.ToLower(c), prefix)) {
			return &existing[i]
		}
	}
	return nil
}

func doJSON[T any](ctx context.Context, client *http.Client, baseURL, token, method, path string, body any, dst *T) error {
	if client == nil {
		client = &http.Client{Timeout: 10 * time.Second}
	}
	if baseURL == "" {
		baseURL = defaultBaseURL
	}
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(baseURL, "/")+path, reader)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")

	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return err
	}
	var env apiEnvelope[T]
	if err := json.Unmarshal(raw, &env); err != nil {
		return fmt.Errorf("cloudflare status %d", resp.StatusCode)
	}
	if !env.Success || resp.StatusCode >= 300 {
		if len(env.Errors) > 0 {
			return fmt.Errorf("cloudflare: %s", env.Errors[0].Message)
		}
		return fmt.Errorf("cloudflare status %d", resp.StatusCode)
	}
	if dst != nil {
		*dst = env.Result
	}
	return nil
}
