package server

import (
	"bytes"
	"fmt"
	"strings"
	"surn/internal/auth"
	"surn/internal/notify"
	"testing"
)

func TestNotifications(t *testing.T) {
	c, app := newSite(t)
	path := "/api/notifications/webhook"
	secret := "https://example.com/very-secret"
	in := values{"enabled": true, "events": []string{"live"}, "secret": secret}
	c.wantStatus(c.send("PUT", path, in), 204)
	data, err := c.st.Notification(t.Context(), "webhook")
	if err != nil || bytes.Contains(data, []byte(secret)) {
		t.Fatal("secret storage")
	}
	if r := c.do("GET", path, "", nil); r.status != 200 || strings.Contains(r.raw, secret) {
		t.Fatal("secret exposed")
	}
	in["secret"] = ""
	c.wantStatus(c.send("PUT", path, in), 204)
	c.do("POST", app+"/deployments", "", nil)
	c.wantApp(app, "running", "live")
	d, _, err := c.st.Pending(t.Context())
	if err != nil || d.Event != "live" || d.Channel != "webhook" {
		t.Fatal(d, err)
	}
	c.wantStatus(c.do("POST", path+"/test", "", nil), 200)
	if r := c.do("GET", "/api/notifications/history", "", nil); !strings.Contains(r.raw, "test") {
		t.Fatal(r.raw)
	}
}

func TestEmailKeyAndDeliveryHistory(t *testing.T) {
	c, _ := newSite(t)
	ctx := t.Context()
	path := "/api/notifications/email"
	key := "example-secret-key"
	in := values{"provider": "resend", "secret": key, "from": "a@example.invalid", "to": "b@example.invalid"}
	c.wantStatus(c.send("PUT", path, in), 204)
	in["secret"] = ""
	c.wantStatus(c.send("PUT", path, in), 204)
	data, err := c.st.Notification(ctx, "email")
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := notify.Decode(c.dir, "email", data)
	if err != nil || cfg.Secret != key {
		t.Fatal("lost key")
	}
	id, err := c.st.TestNotification(ctx, "email")
	if err != nil {
		t.Fatal(err)
	}
	to, err := auth.Seal(c.dir, fmt.Sprintf("delivery/%d", id), []byte(cfg.To))
	if err != nil {
		t.Fatal(err)
	}
	if err = c.st.FinishDelivery(ctx, id, "sent", cfg.Provider, to); err != nil {
		t.Fatal(err)
	}
	in["to"] = "new@example.invalid"
	c.wantStatus(c.send("PUT", path, in), 204)
	r := c.do("GET", "/api/notifications/history?channel=email", "", nil)
	if !strings.Contains(r.raw, cfg.To) || !strings.Contains(r.raw, "resend") || strings.Contains(r.raw, key) || strings.Contains(r.raw, "new@example.invalid") {
		t.Fatal("incorrect email history")
	}
}
