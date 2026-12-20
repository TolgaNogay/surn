package server

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestLocalTerminal(t *testing.T) {
	c := newClient(t)
	c.wantStatus(c.do("GET", "/api/terminal", "", nil), 401)
	c.register()
	c.wantStatus(c.do("GET", "/api/terminal/localhost", "", map[string]string{"Origin": "http://example.org"}), 403)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	dial := func(pass string) *websocket.Conn {
		conn, _, err := websocket.Dial(ctx, c.url+"/api/terminal/localhost", &websocket.DialOptions{HTTPClient: c.http, HTTPHeader: http.Header{"Origin": []string{c.url}}})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.CloseNow() })
		if err := conn.Write(ctx, websocket.MessageText, []byte(pass)); err != nil {
			t.Fatal(err)
		}
		return conn
	}
	bad := dial("wrong")
	if _, _, err := bad.Read(ctx); websocket.CloseStatus(err) != 4001 {
		t.Fatalf("password rejection: %v", err)
	}
	conn := dial(password)
	if _, data, err := conn.Read(ctx); err != nil || string(data) != "ready" {
		t.Fatalf("handshake: %s %v", data, err)
	}
	if err := conn.Write(ctx, websocket.MessageBinary, []byte("echo $((123+456))\r")); err != nil {
		t.Fatal(err)
	}
	var output strings.Builder
	for !strings.Contains(output.String(), "579") {
		_, data, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		output.Write(data)
	}
	conn.CloseNow()

	// Oversized passwords are rejected without double-counting against the rate limit,
	// and a valid sign-in resets the counter so repeated sessions do not lock out the admin.
	oversized := strings.Repeat("a", 1025)
	for range 9 {
		rej := dial(oversized)
		if _, _, err := rej.Read(ctx); websocket.CloseStatus(err) != 4001 {
			t.Fatalf("oversized password rejection: %v", err)
		}
	}
	again := dial(password)
	if _, data, err := again.Read(ctx); err != nil || string(data) != "ready" {
		t.Fatalf("valid session after 9 failures: %s %v", data, err)
	}
	again.CloseNow()
	third := dial(password)
	if _, data, err := third.Read(ctx); err != nil || string(data) != "ready" {
		t.Fatalf("valid session should reset limiter: %s %v", data, err)
	}
}
