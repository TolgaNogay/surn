package cloudflare

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	surnmail "surn/internal/mail"
)

func TestVerifyAndSyncMailDNS(t *testing.T) {
	var created []map[string]any
	var updated []string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer cf-secret" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"success":false,"errors":[{"code":10000,"message":"Authentication error"}]}`))
			return
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/user/tokens/verify":
			_, _ = w.Write([]byte(`{"success":true,"result":{"status":"active"}}`))
		case r.Method == http.MethodGet && r.URL.Path == "/zones":
			if r.URL.Query().Get("name") == "example.com" {
				_, _ = w.Write([]byte(`{"success":true,"result":[{"id":"zone-1","name":"example.com"}]}`))
				return
			}
			_, _ = w.Write([]byte(`{"success":true,"result":[]}`))
		case r.Method == http.MethodGet && r.URL.Path == "/zones/zone-1/dns_records":
			recType := r.URL.Query().Get("type")
			name := r.URL.Query().Get("name")
			if recType == "TXT" && name == "example.com" {
				_, _ = w.Write([]byte(`{"success":true,"result":[{"id":"txt-gv","type":"TXT","name":"example.com","content":"google-site-verification=abc"},{"id":"txt-spf","type":"TXT","name":"example.com","content":"v=spf1 ~all"}]}`))
				return
			}
			_, _ = w.Write([]byte(`{"success":true,"result":[]}`))
		case r.Method == http.MethodPut && strings.HasPrefix(r.URL.Path, "/zones/zone-1/dns_records/"):
			updated = append(updated, r.URL.Path)
			_, _ = w.Write([]byte(`{"success":true,"result":{"id":"txt-spf"}}`))
		case r.Method == http.MethodPost && r.URL.Path == "/zones/zone-1/dns_records":
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			created = append(created, body)
			_, _ = w.Write([]byte(`{"success":true,"result":{"id":"new-rec"}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	ctx := context.Background()
	if err := VerifyToken(ctx, srv.Client(), srv.URL, "cf-secret"); err != nil {
		t.Fatalf("verify token: %v", err)
	}

	recs := surnmail.ExpectedRecords("example.com", "mail.example.com", "surn", "PUBKEY", "1.2.3.4")
	res, err := SyncMailDNS(ctx, srv.Client(), srv.URL, "cf-secret", "example.com", recs)
	if err != nil {
		t.Fatalf("sync mail dns: %v", err)
	}
	if res.ZoneID != "zone-1" || res.Updated != 1 || res.Created != 4 {
		t.Fatalf("unexpected sync result: %+v", res)
	}
	if len(updated) != 1 || updated[0] != "/zones/zone-1/dns_records/txt-spf" {
		t.Fatalf("expected txt-spf to be updated while preserving google-site-verification, got %v", updated)
	}
	if len(created) != 4 {
		t.Fatalf("expected 4 created records, got %d", len(created))
	}
}
