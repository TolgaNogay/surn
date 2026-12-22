package server

import (
	"fmt"
	"strings"
	"testing"
)

func TestAppTaskAPI(t *testing.T) {
	c, app := newSite(t)
	input := values{"name": "Cleanup", "command": "echo hello", "cron": "0 * * * *", "timezone": "UTC", "timeoutSec": 60, "enabled": false}
	badCases := values{"cron": "invalid", "timezone": "invalid", "timeoutSec": 1, "command": ""}
	for key, value := range badCases {
		bad := values{}
		for k, v := range input {
			bad[k] = v
		}
		bad[key] = value
		c.wantField(c.send("POST", app+"/tasks", bad), key)
	}
	created := c.send("POST", app+"/tasks", input)
	c.wantStatus(created, 201)
	task := fmt.Sprintf("%s/tasks/%v", app, created.body["id"])
	c.wantStatus(c.do("POST", task+"/run", "", nil), 200)
	if res := c.do("GET", app+"/tasks", "", nil); !strings.Contains(res.raw, `"problem":"not_deployed"`) {
		t.Fatal(res.raw)
	}
	c.wantStatus(c.do("POST", app+"/deployments", "", nil), 201)
	c.wantApp(app, "running", "live")
	result := c.do("POST", task+"/run", "", nil)
	c.wantStatus(result, 200)
	if result.body["status"] != "succeeded" || result.body["output"] != "task output\n" {
		t.Fatal(result.raw)
	}
	input["command"] = "echo changed"
	c.wantStatus(c.send("PUT", task, input), 200)
	c.wantStatus(c.do("DELETE", task, "", nil), 204)
	c.wantStatus(c.do("POST", task+"/run", "", nil), 404)
}
