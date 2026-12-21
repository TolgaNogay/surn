package server

import (
	"fmt"
	"testing"
)

func TestRemoteServerNodesFlow(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()

	list := c.do("GET", "/api/servers/nodes", "", nil)
	c.wantStatus(list, 200)

	// Invalid address rejected
	c.wantField(c.post("/api/servers/nodes", values{
		"name":    "eu-node",
		"address": "bad host name",
	}), "address")

	// Valid manual server creation
	created := c.post("/api/servers/nodes", values{
		"name":          "eu-node-1",
		"description":   "Frankfurt worker",
		"provider":      "hetzner",
		"address":       "10.20.30.40",
		"sshUser":       "root",
		"sshPort":       22,
		"timeoutSec":    2,
		"timezone":      "Europe/Berlin",
		"imageScanning": true,
	})
	c.wantStatus(created, 201)
	id := int64(created.body["id"].(float64))
	if created.body["name"] != "eu-node-1" || created.body["provider"] != "hetzner" || created.body["imageScanning"] != true {
		t.Fatalf("created = %s", created.raw)
	}

	addr := c.do("GET", fmt.Sprintf("/api/servers/nodes/%d/address", id), "", nil)
	c.wantStatus(addr, 200)
	if addr.body["address"] != "10.20.30.40" {
		t.Fatalf("address = %s", addr.raw)
	}

	val := c.post(fmt.Sprintf("/api/servers/nodes/%d/validate", id), values{})
	c.wantStatus(val, 200)

	upd := c.send("PUT", fmt.Sprintf("/api/servers/nodes/%d", id), values{
		"name":          "eu-node-1",
		"description":   "Updated desc",
		"provider":      "hetzner",
		"sshUser":       "ubuntu",
		"sshPort":       2222,
		"timeoutSec":    5,
		"timezone":      "UTC",
		"imageScanning": false,
	})
	c.wantStatus(upd, 200)
	if upd.body["sshUser"] != "ubuntu" || upd.body["sshPort"] != 2222.0 {
		t.Fatalf("updated = %s", upd.raw)
	}

	c.wantStatus(c.do("DELETE", fmt.Sprintf("/api/servers/nodes/%d", id), "", nil), 204)
}
