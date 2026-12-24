package server

import (
	"context"
	"fmt"
	"testing"

	"surn/internal/cloudflare"
	surnmail "surn/internal/mail"
)

func TestCloudflareIntegrationAndMailSync(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	s := newServer(c.st, c.deploys, c.dir, 10_000_000_000)
	s.cfHooks = cloudflareHooks{
		VerifyToken: func(context.Context, string) error { return nil },
		SyncMailDNS: func(_ context.Context, _ string, _ string, recs []surnmail.DNSRecord) (cloudflare.SyncResult, error) {
			return cloudflare.SyncResult{ZoneID: "z1", Created: len(recs), Updated: 0}, nil
		},
	}
	s.mailHooks = mailHooks{
		Start: func(context.Context, string, string, string, bool) error { return nil },
		Stop:  func(context.Context, string, bool) error { return nil },
		VerifyDNS: func(_ context.Context, domain, host, sel, pub, ip string) ([]surnmail.DNSRecord, bool) {
			recs := surnmail.ExpectedRecords(domain, host, sel, pub, ip)
			for i := range recs {
				recs[i].Verified = true
			}
			return recs, true
		},
	}
	c.serve(s)

	created := c.post("/api/integrations/cloudflare", values{
		"name":  "Main Cloudflare",
		"token": "cf-token-1234567890",
	})
	if created.status != 201 {
		t.Fatalf("create cloudflare: status=%d body=%v", created.status, created.body)
	}
	cfID := fmt.Sprintf("%.0f", created.body["id"].(float64))

	tested := c.post("/api/integrations/cloudflare/"+cfID+"/test", values{})
	if tested.status != 200 || tested.body["ok"] != true {
		t.Fatalf("test cloudflare: status=%d body=%v", tested.status, tested.body)
	}

	dom := c.post("/api/mail/domains", values{"domain": "example.com"})
	if dom.status != 201 {
		t.Fatalf("create mail domain: status=%d body=%v", dom.status, dom.body)
	}
	domID := fmt.Sprintf("%.0f", dom.body["id"].(float64))

	synced := c.post("/api/mail/domains/"+domID+"/cloudflare", values{})
	if synced.status != 200 || synced.body["verified"] != true || synced.body["zoneId"] != "z1" {
		t.Fatalf("sync mail domain cloudflare: status=%d body=%v", synced.status, synced.body)
	}

	ov := c.send("GET", "/api/mail", nil)
	if ov.status != 200 || ov.body["cloudflareConfigured"] != true {
		t.Fatalf("mail overview cloudflareConfigured: %v", ov.body)
	}

	del := c.send("DELETE", "/api/integrations/cloudflare/"+cfID, nil)
	if del.status != 204 {
		t.Fatalf("delete cloudflare: status=%d", del.status)
	}
}
