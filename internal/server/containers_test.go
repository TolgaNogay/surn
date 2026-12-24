package server

import (
	"context"
	"testing"

	"surn/internal/containers"
)

func TestContainersEndpoints(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	var lastAction string
	s := newServer(c.st, c.deploys, c.dir, 10_000_000_000)
	s.containerHooks = containerHooks{
		List: func(context.Context) ([]containers.Info, error) {
			return []containers.Info{
				{ID: "abc123456789", Name: "surn-web", Image: "nginx:latest", State: "running", Status: "Up 1 hour"},
			}, nil
		},
		Action: func(_ context.Context, id, action string) error {
			lastAction = id + ":" + action
			return nil
		},
		Logs: func(_ context.Context, id string, tail int) (string, error) {
			return "log-line-1 for " + id, nil
		},
	}
	c.serve(s)

	res := c.send("GET", "/api/containers", nil)
	if res.status != 200 {
		t.Fatalf("list containers: status=%d", res.status)
	}

	act := c.post("/api/containers/abc123456789/restart", values{})
	if act.status != 204 || lastAction != "abc123456789:restart" {
		t.Fatalf("restart container: status=%d lastAction=%s", act.status, lastAction)
	}

	logs := c.send("GET", "/api/containers/abc123456789/logs?tail=50", nil)
	if logs.status != 200 || logs.body["logs"] != "log-line-1 for abc123456789" {
		t.Fatalf("container logs: status=%d body=%v", logs.status, logs.body)
	}
}
