package server

import (
	"strings"
	"testing"
)

func TestFeedback(t *testing.T) {
	c := newClient(t)
	c.wantStatus(c.do("GET", "/api/feedback", "", nil), 401)
	c.wantStatus(c.send("POST", "/api/feedback", values{}), 401)
	c.register()
	c.wantField(c.send("POST", "/api/feedback", values{"kind": "invalid", "title": "Valid title", "message": "Detailed feedback"}), "kind")
	c.wantField(c.send("POST", "/api/feedback", values{"kind": "idea", "title": "Valid title", "message": "Detailed feedback", "page": "/settings?token=secret"}), "page")
	c.wantStatus(c.send("POST", "/api/feedback", values{"kind": "idea", "title": " Theme options ", "message": " More theme choices please. ", "page": "/settings/appearance"}), 201)
	r := c.do("GET", "/api/feedback", "", nil)
	if r.status != 200 || !strings.Contains(r.raw, "\"title\":\"Theme options\"") || !strings.Contains(r.raw, "\"state\":\"draft\"") {
		t.Fatal(r.raw)
	}
}
