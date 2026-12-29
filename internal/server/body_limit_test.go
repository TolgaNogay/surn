package server

import (
	"strings"
	"testing"
)

func TestComposePayloadWithinValidatorLimitIsAccepted(t *testing.T) {
	c := newClient(t)
	c.register()
	c.wantStatus(c.post("/api/projects", values{"name": "Blog"}), 201)

	small := "services:\n  web:\n    image: nginx\n"
	large := small + strings.Repeat("# padding line\n", 5000)     // ~75 KiB, over the old 64 KiB body cap
	tooLarge := small + strings.Repeat("# padding line\n", 18000) // > 256 KiB validator limit

	body := func(name, compose string) values {
		return values{"name": name, "sourceType": "compose", "composeYaml": compose, "port": 3000}
	}

	c.wantStatus(c.post("/api/environments/1/apps", body("small", small)), 201)
	r := c.post("/api/environments/1/apps", body("large", large))
	c.wantStatus(r, 201)
	if got, _ := r.body["composeYaml"].(string); got != large {
		t.Fatalf("stored composeYaml length = %d, want %d", len(got), len(large))
	}

	// The validator's 256 KiB ceiling still applies once the body limit allows it through.
	r = c.post("/api/environments/1/apps", body("too-large", tooLarge))
	c.wantStatus(r, 422)
	if r.body["error"] != "form_invalid" {
		t.Fatalf("oversized compose response = %s", r.raw)
	}
}
