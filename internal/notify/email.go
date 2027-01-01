package notify

import (
	"bytes"
	"fmt"
	"html/template"
	"mime/multipart"
	"mime/quotedprintable"
	"net/textproto"
	"net/url"
	"os"
	"strings"
	"surn/internal/store"
	"time"
)

var titles = map[string]string{
	"test": "Test e-postası başarıyla ulaştı", "live": "Yayın başarıyla tamamlandı", "failed": "Yayın başarısız oldu", "cancelled": "Yayın iptal edildi", "start": "Uygulama başlatıldı", "stop": "Uygulama durduruldu", "cpu": "CPU kullanımı eşik değerini aştı", "ram": "Bellek kullanımı eşik değerini aştı", "disk": "Disk kullanımı eşik değerini aştı", "docker": "Docker bağlantısı kesildi", "login": "Panelde yeni oturum açıldı", "denied": "Başarısız giriş denemesi",
}

var card = template.Must(template.New("email").Parse(`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
@import url('https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&display=swap');
</style></head>
<body style="margin:0;background:#f5f5f7;color:#191c20;font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f5f7"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;text-align:left">
<tr><td bgcolor="#ffffff" style="font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;border-radius:18px;padding:32px 28px;font-size:16px;line-height:1.55">
<strong style="color:#30766f;font-size:18px">Surn</strong>
<h1 style="margin:18px 0;font-size:24px;font-weight:600;line-height:1.33;letter-spacing:-0.6px">{{.Title}}</h1>
<p style="margin:0 0 14px">Merhaba,</p>
<p style="margin:0 0 18px;overflow-wrap:anywhere;white-space:pre-line">{{.Detail}}</p>
{{if .Link}}<a href="{{.Link}}" style="display:inline-block;background:#30766f;color:#fff;text-decoration:none;font-weight:500;font-size:14px;border-radius:10px;padding:12px 20px">Bildirim geçmişini aç</a>
<div style="border-top:1px solid #e8eaed;margin-top:26px;padding-top:18px;font-size:13px;color:#767881">Düğme çalışmıyorsa bu bağlantıyı tarayıcına yapıştırabilirsin.<br>
<a style="color:#276d67;word-break:break-all" href="{{.Link}}">{{.Link}}</a></div>{{end}}
</td></tr><tr><td style="font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;padding:20px 6px;color:#787b83;font-size:13px;line-height:1.55">Bu e-postayı adresin Surn bildirim ayarlarında alıcı olarak yer aldığı için aldın.</td></tr>
</table></td></tr></table></body></html>`))

var testCard = template.Must(template.New("transactional-test").Parse(`<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
@import url('https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700&display=swap');
</style></head>
<body style="margin:0;background:#f5f5f7;color:#191c20;font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Surn işlemsel e-posta yapılandırmanız test gönderimini başarıyla tamamladı.</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f5f5f7"><tr><td align="center" style="padding:32px 14px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;text-align:left">
<tr><td bgcolor="#ffffff" style="font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;border:1px solid #e6e8ec;border-radius:18px;padding:32px 28px;font-size:15px;line-height:1.6;color:#191c20">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td style="font-size:18px;font-weight:700;color:#30766f;letter-spacing:-0.3px">Surn</td>
<td align="right"><span style="display:inline-block;background:#eef6f5;color:#276d67;border:1px solid #cbe4e0;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600">Test Doğrulandı</span></td>
</tr></table>
<h1 style="margin:20px 0 12px;font-size:23px;font-weight:600;line-height:1.32;letter-spacing:-0.5px;color:#111418">Test e-postası başarıyla ulaştı</h1>
<p style="margin:0 0 12px">Merhaba,</p>
<p style="margin:0 0 20px;color:#3f444d"><strong>{{.InstanceName}}</strong> üzerindeki işlemsel e-posta ayarlarınız doğrulandı ve test iletisi sorunsuz şekilde teslim edildi.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafb;border:1px solid #e6e8ec;border-radius:12px">
<tr><td style="padding:14px 16px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:13px;line-height:1.55">
<tr><td style="padding:4px 0;color:#6c717a;width:110px">Sağlayıcı</td><td style="padding:4px 0;color:#111418;font-weight:600">{{.Provider}}</td></tr>
<tr><td style="padding:4px 0;color:#6c717a">Gönderen</td><td style="padding:4px 0;color:#111418;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12.5px;word-break:break-all">{{.From}}</td></tr>
<tr><td style="padding:4px 0;color:#6c717a">Panel</td><td style="padding:4px 0;color:#111418">{{.InstanceName}}</td></tr>
<tr><td style="padding:4px 0;color:#6c717a">Zaman</td><td style="padding:4px 0;color:#111418">{{.SentAt}}</td></tr>
</table>
</td></tr></table>
{{if .Link}}<div style="margin-top:22px"><a href="{{.Link}}" style="display:inline-block;background:#30766f;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;border-radius:10px;padding:11px 18px">E-posta ayarlarını aç</a></div>
<div style="border-top:1px solid #e8eaed;margin-top:24px;padding-top:16px;font-size:12.5px;color:#767881">Düğme çalışmazsa bu bağlantıyı tarayıcına yapıştırabilirsin:<br>
<a style="color:#276d67;word-break:break-all" href="{{.Link}}">{{.Link}}</a></div>{{end}}
</td></tr>
<tr><td style="font-family:'Inter Tight',-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;padding:18px 6px 6px;color:#787b83;font-size:12.5px;line-height:1.55">Bu test iletisi <strong>{{.InstanceName}}</strong> panelindeki <em>Ayarlar › E-posta</em> bölümünden gönderildi.</td></tr>
</table></td></tr></table></body></html>`))

func validPanelJoin(raw, elem string) string {
	if raw == "" {
		raw = os.Getenv("SURN_URL")
	}
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil {
		return ""
	}
	u.RawQuery = ""
	u.Fragment = ""
	return u.JoinPath(elem).String()
}

// TransactionalTestEmail builds a branded Surn subject, plain-text body, and HTML card template for email delivery tests.
func TransactionalTestEmail(panelURL, instanceName, provider, fromDisplay string, sentAt time.Time) (string, string, string) {
	if strings.TrimSpace(instanceName) == "" {
		instanceName = "Surn"
	}
	if strings.TrimSpace(provider) == "" {
		provider = "SMTP"
	}
	link := validPanelJoin(panelURL, "settings/email")
	ts := sentAt.UTC().Format("02.01.2006 15:04:05 UTC")
	subject := "Surn · Test e-postası başarıyla ulaştı"
	text := fmt.Sprintf(
		"%s\n\nMerhaba,\n\n%s üzerindeki işlemsel e-posta ayarlarınız doğrulandı ve test iletisi sorunsuz şekilde teslim edildi.\n\nSağlayıcı: %s\nGönderen: %s\nPanel: %s\nZaman: %s",
		subject, instanceName, provider, fromDisplay, instanceName, ts,
	)
	if link != "" {
		text += "\n\nE-posta ayarlarını aç\n" + link
	}
	var buf bytes.Buffer
	data := struct {
		InstanceName string
		Provider     string
		From         string
		SentAt       string
		Link         string
	}{
		InstanceName: instanceName,
		Provider:     provider,
		From:         fromDisplay,
		SentAt:       ts,
		Link:         link,
	}
	if err := testCard.Execute(&buf, data); err != nil {
		return subject, text, template.HTMLEscapeString(text)
	}
	return subject, text, buf.String()
}

func emailContent(d store.Delivery) (string, string, string) {
	title, detail := titles[d.Event], d.Detail
	if d.Event == "test" {
		detail = "Surn e-posta ayarların çalışıyor. Bildirimleri etkinleştirdiğinde seçtiğin olaylarla ilgili güncellemeleri bu adrese göndereceğiz."
	}
	if detail == "" {
		detail = "Ayrıntıları Surn panelindeki bildirim geçmişinde inceleyebilirsin."
	}
	text := title + "\n\nMerhaba,\n\n" + detail
	link := validPanelJoin("", "notifications/history")
	if link != "" {
		text += "\n\nBildirim geçmişini aç\n" + link
	}
	var buf bytes.Buffer
	if err := card.Execute(&buf, struct{ Title, Detail, Link string }{title, detail, link}); err != nil {
		return "Surn · " + title, text, template.HTMLEscapeString(text)
	}
	return "Surn · " + title, text, buf.String()
}

func alternative(text, html string) string {
	var buf bytes.Buffer
	m := multipart.NewWriter(&buf)
	fmt.Fprintf(&buf, "Content-Type: multipart/alternative; boundary=%q\r\n\r\n", m.Boundary())
	for i, body := range []string{text, html} {
		part, _ := m.CreatePart(textproto.MIMEHeader{"Content-Type": {[]string{"text/plain", "text/html"}[i] + "; charset=UTF-8"}, "Content-Transfer-Encoding": {"quoted-printable"}})
		w := quotedprintable.NewWriter(part)
		w.Write([]byte(body))
		w.Close()
	}
	m.Close()
	return strings.TrimSpace(buf.String()) + "\r\n"
}
