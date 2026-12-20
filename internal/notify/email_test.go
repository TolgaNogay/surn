package notify

import (
	"strings"
	"surn/internal/store"
	"testing"
	"time"
)

func TestEmailCard(t *testing.T) {
	t.Setenv("SURN_URL", "https://panel.example.org/")
	_, text, html := emailContent(store.Delivery{Event: "live", Detail: "<script>app</script>"})
	if strings.Contains(html, "<script>") || !strings.Contains(html, "&lt;script&gt;") || !strings.Contains(html, "https://panel.example.org/notifications/history") {
		t.Fatal(html)
	}
	if !strings.Contains(html, "family=Inter+Tight") || !strings.Contains(html, "font-family:'Inter Tight'") {
		t.Fatal("missing panel font")
	}
	body := alternative(text, html)
	if !strings.Contains(body, "text/plain") || !strings.Contains(body, "text/html") {
		t.Fatal(body)
	}
	t.Setenv("SURN_URL", "")
	_, _, html = emailContent(store.Delivery{Event: "test"})
	if strings.Contains(html, "href=") || !strings.Contains(html, "ayarların çalışıyor") {
		t.Fatal(html)
	}
}

func TestTransactionalTestEmail(t *testing.T) {
	subject, text, html := TransactionalTestEmail(
		"https://panel.example.org",
		"Prod Panel",
		"Resend",
		"Surn <onboarding@resend.dev>",
		time.Date(2026, 12, 20, 22, 53, 0, 0, time.UTC),
	)
	if !strings.Contains(subject, "Test e-postası") {
		t.Fatalf("unexpected subject: %q", subject)
	}
	if !strings.Contains(text, "Resend") || !strings.Contains(text, "https://panel.example.org/settings/email") {
		t.Fatalf("unexpected text body: %s", text)
	}
	if !strings.Contains(html, "Test e-postası başarıyla ulaştı") ||
		!strings.Contains(html, "&lt;onboarding@resend.dev&gt;") ||
		!strings.Contains(html, "https://panel.example.org/settings/email") {
		t.Fatalf("unexpected html body: %s", html)
	}
}
