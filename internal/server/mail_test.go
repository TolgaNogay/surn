package server

import (
	"context"
	"errors"
	"fmt"
	"testing"

	surnmail "surn/internal/mail"
)

func TestMailLifecycleAndPurge(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	var started, stopped, purged, checkedPort bool
	var syncedEmail string
	var syncedQuota int

	s := newServer(c.st, c.deploys, c.dir, 10_000_000_000)
	s.mailHooks = mailHooks{
		Start: func(_ context.Context, _, hostname, _ string, rc bool) error {
			started = true
			if hostname != "mail.example.com" || !rc {
				t.Fatalf("unexpected start args: %s %v", hostname, rc)
			}
			return nil
		},
		Stop: func(_ context.Context, _ string, purge bool) error {
			stopped = true
			purged = purge
			return nil
		},
		VerifyDNS: func(_ context.Context, domain, host, sel, pub, _ string) ([]surnmail.DNSRecord, bool) {
			return surnmail.ExpectedRecords(domain, host, sel, pub, "1.2.3.4"), true
		},
		SyncAccount: func(_ context.Context, _, email, _, _ string, quotaMB int) error {
			syncedEmail = email
			syncedQuota = quotaMB
			return nil
		},
		SyncDomain:  func(context.Context, string, string) error { return nil },
		SyncDKIM:    func(context.Context, string, string, string, []byte) error { return nil },
		DelAccount:  func(context.Context, string, string) error { return nil },
		Port25Check: func(context.Context) bool { checkedPort = true; return true },
	}
	c.serve(s)

	if status := c.send("GET", "/api/mail/status", nil); status.body["enabled"] != false {
		t.Fatalf("unexpected mail status: %v", status.body)
	}

	overview := c.send("GET", "/api/mail?checkPort25=1", nil)
	c.wantStatus(overview, 200)
	service := overview.body["service"].(map[string]any)
	if started || checkedPort || service["enabled"] != false || service["roundcubeEnabled"] != false {
		t.Fatal("opening mail on a fresh installation must leave both services disabled and skip the port check")
	}

	// 1. Enable mail service + Roundcube
	en := c.post("/api/mail/enable", values{
		"hostname":         "mail.example.com",
		"roundcubeEnabled": true,
		"roundcubeDomain":  "webmail.example.com",
	})
	c.wantStatus(en, 200)
	if !started {
		t.Fatal("expected mail Start hook to run")
	}

	if status := c.send("GET", "/api/mail/status", nil); status.body["enabled"] != true {
		t.Fatalf("unexpected mail status: %v", status.body)
	}

	// 2. Add mail domain & verify DNS
	dom := c.post("/api/mail/domains", values{"domain": "example.com"})
	c.wantStatus(dom, 201)
	domID := int64(dom.body["id"].(float64))

	ver := c.post(fmt.Sprintf("/api/mail/domains/%d/verify", domID), values{})
	c.wantStatus(ver, 200)
	if ver.body["verified"] != true {
		t.Fatalf("expected verified=true, got %s", ver.raw)
	}

	// 3. Create mailbox with 1 GB (1024 MB) quota
	mb := c.post("/api/mail/mailboxes", values{
		"domainId":  domID,
		"localPart": "info",
		"fullName":  "Tolga Nogay",
		"password":  "StrongPass123!",
		"quotaMb":   1024,
	})
	c.wantStatus(mb, 201)
	if syncedEmail != "info@example.com" || syncedQuota != 1024 {
		t.Fatalf("unexpected sync: %s %d", syncedEmail, syncedQuota)
	}

	// 4. Purge & disable frees all mail data
	dis := c.post("/api/mail/disable", values{"purge": true})
	c.wantStatus(dis, 204)
	if !stopped || !purged {
		t.Fatalf("expected stopped=true purged=true, got %v %v", stopped, purged)
	}

	ov := c.do("GET", "/api/mail", "", nil)
	c.wantStatus(ov, 200)
	if len(ov.body["domains"].([]any)) != 0 || len(ov.body["mailboxes"].([]any)) != 0 {
		t.Fatalf("expected cleared mail data after purge, got %s", ov.raw)
	}
}

func TestMailSyncFailuresDoNotReportSuccess(t *testing.T) {
	c := newClient(t)
	c.register()
	s := newServer(c.st, c.deploys, c.dir, 10_000_000_000)
	s.mailHooks = mailHooks{
		Start:      func(context.Context, string, string, string, bool) error { return nil },
		SyncDomain: func(context.Context, string, string) error { return errors.New("unavailable") },
		SyncDKIM:   func(context.Context, string, string, string, []byte) error { return nil },
	}
	c.serve(s)
	c.wantStatus(c.post("/api/mail/enable", values{"hostname": "mail.example.com"}), 200)
	c.wantStatus(c.post("/api/mail/domains", values{"domain": "example.com"}), 502)
	ov := c.do("GET", "/api/mail", "", nil)
	c.wantStatus(ov, 200)
	if len(ov.body["domains"].([]any)) != 0 {
		t.Fatalf("failed domain sync left a domain: %s", ov.raw)
	}

	s.mailHooks.SyncDomain = func(context.Context, string, string) error { return nil }
	s.mailHooks.SyncDKIM = func(context.Context, string, string, string, []byte) error { return errors.New("unavailable") }
	c.wantStatus(c.post("/api/mail/domains", values{"domain": "example.com"}), 502)
	ov = c.do("GET", "/api/mail", "", nil)
	c.wantStatus(ov, 200)
	if len(ov.body["domains"].([]any)) != 0 {
		t.Fatalf("failed DKIM sync left a domain: %s", ov.raw)
	}
	s.mailHooks.SyncDKIM = func(context.Context, string, string, string, []byte) error { return nil }
	dom := c.post("/api/mail/domains", values{"domain": "example.com"})
	c.wantStatus(dom, 201)
	s.mailHooks.SyncAccount = func(context.Context, string, string, string, string, int) error { return errors.New("unavailable") }
	c.wantStatus(c.post("/api/mail/mailboxes", values{
		"domainId": int64(dom.body["id"].(float64)), "localPart": "info", "fullName": "Test User",
		"password": "StrongPass123!", "quotaMb": 100,
	}), 502)
	ov = c.do("GET", "/api/mail", "", nil)
	c.wantStatus(ov, 200)
	if len(ov.body["mailboxes"].([]any)) != 0 {
		t.Fatalf("failed mailbox sync left a mailbox: %s", ov.raw)
	}
}
