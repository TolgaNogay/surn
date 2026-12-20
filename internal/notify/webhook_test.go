package notify

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"surn/internal/store"
)

type mockTransport func(*http.Request) (*http.Response, error)

func (f mockTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestWebhookFormats(t *testing.T) {
	original := client
	t.Cleanup(func() { client = original })
	for _, tc := range []struct {
		channel, url string
		discord      bool
	}{
		{"webhook", "https://discord.com/api/webhooks/123/example?wait=true", true},
		{"discord", "https://discord.com/api/webhooks/123/example", true},
		{"webhook", "https://example.invalid/hook", false},
		{"webhook", "https://discord.com.example.invalid/api/webhooks/123/example", false},
	} {
		t.Run(tc.channel+"/"+tc.url, func(t *testing.T) {
			client = &http.Client{Transport: mockTransport(func(r *http.Request) (*http.Response, error) {
				if r.Method != "POST" || r.URL.String() != tc.url || r.Header.Get("Content-Type") != "application/json" {
					t.Fatal("invalid request")
				}
				var body struct {
					Content, Event, Text string
					Mentions             struct{ Parse []string } `json:"allowed_mentions"`
				}
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					t.Fatal(err)
				}
				if tc.discord {
					if body.Content == "" || body.Mentions.Parse == nil || len(body.Mentions.Parse) != 0 {
						t.Fatal("Discord requires content and disabled mentions")
					}
				} else if body.Event != "test" || body.Text == "" || body.Content != "" {
					t.Fatal("unexpected generic webhook format")
				}
				return &http.Response{StatusCode: 204, Body: http.NoBody}, nil
			})}
			if !send(t.Context(), Config{Secret: tc.url}, store.Delivery{Channel: tc.channel, Event: "test"}) {
				t.Fatal("failed delivery")
			}
		})
	}
}

func TestCriticalMention(t *testing.T) {
	for _, event := range []string{"failed", "cpu", "ram", "disk", "docker", "test", "live", "cancelled", "login", "denied", "start", "stop"} {
		for _, enabled := range []bool{false, true} {
			msg := discordMessage("app @everyone @here", event, enabled)
			parse := msg["allowed_mentions"].(map[string]any)["parse"].([]string)
			want := enabled && (event == "failed" || event == "cpu" || event == "ram" || event == "disk" || event == "docker")
			if want {
				if len(parse) != 1 || parse[0] != "everyone" || msg["content"] != "@here app @\u200beveryone @\u200bhere" {
					t.Fatal(event, msg)
				}
			} else if len(parse) != 0 {
				t.Fatal(event, msg)
			}
		}
	}
}

func TestChatDeliveries(t *testing.T) {
	original := client
	t.Cleanup(func() { client = original })
	for _, tc := range []struct {
		channel, reply string
		status         int
		want           bool
	}{
		{"telegram", `{"ok":true}`, 200, true},
		{"telegram", `{"ok":false}`, 200, false},
		{"telegram", "unauthorized", 401, false},
		{"slack", "ok\n", 200, true},
		{"slack", "invalid_payload", 200, false},
		{"slack", "ok", 429, false},
	} {
		t.Run(tc.channel, func(t *testing.T) {
			cfg := Config{Secret: "https://hooks.slack.com/services/T1/B1/example"}
			endpoint := cfg.Secret
			if tc.channel == "telegram" {
				cfg.Secret = "123456:fake_token"
				cfg.Chat = "-100123"
				endpoint = "https://api.telegram.org/bot123456:fake_token/sendMessage"
			}
			if !cfg.Valid(tc.channel) {
				t.Fatal("invalid config")
			}
			client = &http.Client{Transport: mockTransport(func(r *http.Request) (*http.Response, error) {
				if r.URL.String() != endpoint || r.Method != "POST" {
					t.Fatal("incorrect request")
				}
				var body map[string]string
				if json.NewDecoder(r.Body).Decode(&body) != nil || body["text"] == "" || body["chat_id"] != cfg.Chat || strings.Contains(body["text"], cfg.Secret) {
					t.Fatal("bad payload")
				}
				if tc.channel == "slack" && strings.Contains(body["text"], "<!here>") {
					t.Fatal("unescaped mention")
				}
				return &http.Response{StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.reply))}, nil
			})}
			if send(t.Context(), cfg, store.Delivery{Channel: tc.channel, Event: "test", Detail: "<!here>"}) != tc.want {
				t.Fatal("incorrect delivery status")
			}
		})
	}
}
