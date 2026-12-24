package server

import (
	"context"
	"testing"

	"surn/internal/addons"
)

func TestAddonsLifecycle(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	var started, updated, stopped, removed bool
	s := newServer(c.st, c.deploys, c.dir, 10_000_000_000)
	s.addonHooks = addonHooks{
		Status: func(_ context.Context, _ string, id string) addons.RuntimeStatus {
			return addons.RuntimeStatus{Installed: started && !removed, Running: started && !stopped && !removed, State: "running", Image: "cloudflare/cloudflared:latest"}
		},
		Start: func(_ context.Context, _, id, token, _ string) error {
			if id == "cloudflared" && token != "tunnel-token-1234" {
				t.Fatalf("unexpected start args: %s %s", id, token)
			}
			started = true
			return nil
		},
		Update: func(_ context.Context, _, id, token, _ string) error {
			if token != "tunnel-token-1234" {
				t.Fatalf("expected unsealed token on update, got %s", token)
			}
			updated = true
			return nil
		},
		Stop: func(context.Context, string, string) error {
			stopped = true
			return nil
		},
		Remove: func(context.Context, string, string) error {
			removed = true
			return nil
		},
	}
	c.serve(s)

	res := c.post("/api/addons/cloudflared/install", values{"token": "tunnel-token-1234"})
	if res.status != 200 || !started {
		t.Fatalf("install addon: status=%d body=%v", res.status, res.body)
	}

	up := c.post("/api/addons/cloudflared/update", values{})
	if up.status != 200 || !updated {
		t.Fatalf("update addon: status=%d", up.status)
	}

	st := c.post("/api/addons/cloudflared/stop", values{})
	if st.status != 204 || !stopped {
		t.Fatalf("stop addon: status=%d", st.status)
	}

	rm := c.send("DELETE", "/api/addons/cloudflared", nil)
	if rm.status != 204 || !removed {
		t.Fatalf("remove addon: status=%d", rm.status)
	}

	var customStarted bool
	s.addonHooks.StartCustom = func(_ context.Context, _ string, spec addons.CustomSpec) error {
		if spec.Image != "containrrr/watchtower:latest" {
			t.Fatalf("unexpected custom image: %s", spec.Image)
		}
		customStarted = true
		return nil
	}
	custom := c.post("/api/addons/custom", values{
		"name":  "Watchtower",
		"image": "containrrr/watchtower:latest",
	})
	if custom.status != 201 || !customStarted {
		t.Fatalf("create custom addon: status=%d body=%v", custom.status, custom.body)
	}

	doz := c.post("/api/addons/dozzle/install", values{})
	if doz.status != 200 {
		t.Fatalf("install tokenless addon dozzle: status=%d body=%v", doz.status, doz.body)
	}
}
