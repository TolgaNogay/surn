package notify

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/netip"
	"net/smtp"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/store"
)

type Config struct {
	Enabled, Configured, MentionHere             bool
	Provider, Host, User, From, To, Chat, Secret string
	Port                                         int
	Events                                       []string
}

var labels = map[string]string{"test": "Test notification", "live": "Deployment succeeded", "failed": "Deployment failed", "cancelled": "Deployment cancelled", "stop": "Application stopped", "start": "Application started", "login": "New sign-in", "denied": "Failed sign-in", "cpu": "CPU threshold exceeded", "ram": "RAM threshold exceeded", "disk": "Disk threshold exceeded", "docker": "Docker unavailable"}
var token = regexp.MustCompile(`^[0-9]+:[a-zA-Z0-9_-]+$`)

func Channel(name string) bool {
	return slices.Contains([]string{"email", "discord", "telegram", "slack", "webhook"}, name)
}
func Decode(dir, name string, data []byte) (Config, error) {
	var c Config
	if len(data) == 0 {
		return c, nil
	}
	raw, err := auth.Unseal(dir, "notification/"+name, data)
	if err != nil {
		return c, err
	}
	err = json.Unmarshal(raw, &c)
	return c, err
}
func (c Config) Valid(name string) bool {
	if !Channel(name) || c.Secret == "" || strings.ContainsAny(c.Secret+c.Host+c.User+c.From+c.To+c.Chat, "\r\n") {
		return false
	}
	for _, event := range c.Events {
		if event == "test" || labels[event] == "" {
			return false
		}
	}
	if c.Enabled && len(c.Events) == 0 {
		return false
	}
	switch name {
	case "email":
		if _, err := mail.ParseAddress(c.From); err != nil {
			return false
		}
		if list, err := mail.ParseAddressList(c.To); err != nil || len(list) > 50 {
			return false
		}
		return c.Provider == "resend" || c.Provider == "brevo" || c.Provider == "smtp" && c.User != "" && c.Host != "" && c.Port > 0 && c.Port <= 65535
	case "telegram":
		return token.MatchString(c.Secret) && c.Chat != ""
	}
	u, err := url.Parse(c.Secret)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Fragment != "" {
		return false
	}
	switch name {
	case "discord":
		return u.Host == "discord.com" && strings.HasPrefix(u.Path, "/api/webhooks/")
	case "slack":
		return slackURL(u)
	}
	return true
}

// Check each resolved address at connection time, including after DNS changes.
func dial(ctx context.Context, network, address string) (net.Conn, error) {
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return nil, err
	}
	ips, err := net.DefaultResolver.LookupNetIP(ctx, "ip", host)
	if err != nil {
		return nil, err
	}
	for _, ip := range ips {
		ip = ip.Unmap()
		if !ip.IsGlobalUnicast() || ip.IsPrivate() || netip.MustParsePrefix("100.64.0.0/10").Contains(ip) || netip.MustParsePrefix("64:ff9b::/96").Contains(ip) {
			continue
		}
		conn, err := (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
		if err == nil {
			return conn, nil
		}
	}
	return nil, errors.New("unavailable destination")
}

var client = &http.Client{Transport: &http.Transport{DialContext: dial, DisableKeepAlives: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }, Timeout: 12 * time.Second}

func slackURL(u *url.URL) bool {
	return (strings.EqualFold(u.Host, "hooks.slack.com") || strings.EqualFold(u.Host, "hooks.slack-gov.com")) && strings.HasPrefix(u.Path, "/services/")
}

func discordMessage(text, event string, mentionHere bool) map[string]any {
	parse := []string{}
	switch event {
	case "failed", "cpu", "ram", "disk", "docker":
		if mentionHere {
			// Discord uses the same permission for @here and @everyone.
			// Only the prefix we add may trigger a mention.
			text = "@here " + strings.ReplaceAll(text, "@", "@\u200b")
			parse = append(parse, "everyone")
		}
	}
	return map[string]any{"content": text, "allowed_mentions": map[string]any{"parse": parse}}
}

func send(ctx context.Context, c Config, d store.Delivery) bool {
	subject := "Surn · " + labels[d.Event]
	text := strings.TrimSpace(subject + "\n" + d.Detail)
	endpoint := c.Secret
	var payload any
	// A Discord URL saved under the generic webhook channel still needs
	// Discord's message format. Keep the original channel for delivery history.
	channel := d.Channel
	if channel == "webhook" {
		u, err := url.Parse(endpoint)
		if err != nil {
			return false
		}
		if slackURL(u) {
			channel = "slack"
		}
		switch strings.ToLower(u.Hostname()) {
		case "discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com":
			if strings.HasPrefix(u.Path, "/api/webhooks/") {
				channel = "discord"
			}
		}
	}
	switch channel {
	case "email":
		subject, text, html := emailContent(d)
		from, _ := mail.ParseAddress(c.From)
		recipients, _ := mail.ParseAddressList(c.To)
		var to []string
		var brevo []map[string]string
		for _, r := range recipients {
			to = append(to, r.Address)
			brevo = append(brevo, map[string]string{"email": r.Address})
		}
		switch c.Provider {
		case "smtp":
			return deliverSMTP(ctx, c, from, to, subject, text, html) == nil
		case "resend":
			endpoint = "https://api.resend.com/emails"
			payload = map[string]any{"from": c.From, "to": to, "subject": subject, "text": text, "html": html}
		case "brevo":
			endpoint = "https://api.brevo.com/v3/smtp/email"
			payload = map[string]any{"sender": map[string]string{"email": from.Address}, "to": brevo, "subject": subject, "textContent": text, "htmlContent": html}
		}
	case "discord":
		payload = discordMessage(text, d.Event, c.MentionHere)
	case "telegram":
		endpoint = "https://api.telegram.org/bot" + c.Secret + "/sendMessage"
		payload = map[string]string{"chat_id": c.Chat, "text": text}
	case "slack":
		safe := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(text)
		payload = map[string]string{"text": safe}
	case "webhook":
		payload = map[string]string{"event": d.Event, "text": text}
	default:
		return false
	}
	body, _ := json.Marshal(payload)
	req, err := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(body))
	if err != nil {
		return false
	}
	req.Header.Set("Content-Type", "application/json")
	if d.Channel == "email" {
		if c.Provider == "resend" {
			req.Header.Set("Authorization", "Bearer "+c.Secret)
		} else {
			req.Header.Set("api-key", c.Secret)
		}
	}
	resp, err := client.Do(req)
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return false
	}
	switch channel {
	case "telegram":
		var result struct {
			OK bool `json:"ok"`
		}
		return json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&result) == nil && result.OK
	case "slack":
		reply, err := io.ReadAll(io.LimitReader(resp.Body, 128))
		return err == nil && strings.TrimSpace(string(reply)) == "ok"
	}
	return true
}

// SendSMTP delivers a plain/HTML transactional email using explicit connection parameters.
func SendSMTP(ctx context.Context, host string, port int, encryption, ehlo string, timeoutSec int, user, password string, from *mail.Address, to []string, subject, text, html string) error {
	conn, err := dial(ctx, "tcp", net.JoinHostPort(host, strconv.Itoa(port)))
	if err != nil {
		return err
	}
	defer conn.Close()
	if timeoutSec <= 0 {
		timeoutSec = 30
	}
	conn.SetDeadline(time.Now().Add(time.Duration(timeoutSec) * time.Second))
	cfg := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if encryption == "tls" || (encryption == "" && port == 465) {
		conn = tls.Client(conn, cfg)
	}
	sc, err := smtp.NewClient(conn, host)
	if err != nil {
		return err
	}
	defer sc.Close()
	if ehlo != "" {
		if err = sc.Hello(ehlo); err != nil {
			return err
		}
	}
	if encryption == "starttls" || (encryption == "" && port != 465) {
		if err = sc.StartTLS(cfg); err != nil {
			return err
		}
	}
	if user != "" {
		if err = sc.Auth(smtp.PlainAuth("", user, password, host)); err != nil {
			return err
		}
	}
	if err = sc.Mail(from.Address); err != nil {
		return err
	}
	for _, address := range to {
		if err = sc.Rcpt(address); err != nil {
			return err
		}
	}
	w, err := sc.Data()
	if err != nil {
		return err
	}
	if _, err = fmt.Fprintf(w, "From: %s\r\nTo: %s\r\nSubject: %s\r\nMIME-Version: 1.0\r\n%s", from.String(), strings.Join(to, ", "), mime.QEncoding.Encode("utf-8", subject), alternative(text, html)); err != nil {
		return err
	}
	return w.Close()
}

func deliverSMTP(ctx context.Context, c Config, from *mail.Address, to []string, subject, text, html string) error {
	return SendSMTP(ctx, c.Host, c.Port, "", "", 12, c.User, c.Secret, from, to, subject, text, html)
}

func Run(ctx context.Context, st *store.Store, dir string) {
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		for ctx.Err() == nil {
			d, data, err := st.Pending(ctx)
			if err != nil {
				break
			}
			c, err := Decode(dir, d.Channel, data)
			state := "failed"
			if len(data) == 0 {
				state = "cancelled"
			} else if err == nil && c.Valid(d.Channel) {
				child, cancel := context.WithTimeout(ctx, 15*time.Second)
				if send(child, c, d) {
					state = "sent"
				}
				cancel()
			}
			var recipients []byte
			provider := ""
			if d.Channel == "email" && c.To != "" {
				provider = c.Provider
				recipients, _ = auth.Seal(dir, fmt.Sprintf("delivery/%d", d.ID), []byte(c.To))
			}
			if st.FinishDelivery(ctx, d.ID, state, provider, recipients) != nil {
				break
			}
		}
	}
}
