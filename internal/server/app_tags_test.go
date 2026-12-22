package server

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestAppTagAssignmentsPreserveOtherResources(t *testing.T) {
	c, app := newSite(t)
	one := c.send("POST", "/api/tags", values{"name": "production", "color": "emerald"})
	c.wantStatus(one, 201)
	two := c.send("POST", "/api/tags", values{"name": "backend", "color": "blue"})
	c.wantStatus(two, 201)
	id1, id2 := one.body["id"], two.body["id"]
	c.wantStatus(c.send("PUT", fmt.Sprintf("/api/tags/%v/resources", id1), values{"resources": []values{{"resourceType": "project", "resourceId": 1}, {"resourceType": "server", "resourceId": 42}}}), 204)
	c.wantStatus(c.send("PUT", app+"/tags", values{"tagIds": []any{id1, id2, id1}}), 204)
	result := c.do("GET", app+"/tags", "", nil)
	c.wantStatus(result, 200)
	if len(result.body["selected"].([]any)) != 2 {
		t.Fatal(result.raw)
	}
	// A bad selection rolls back the entire change rather than clearing valid tags.
	c.wantStatus(c.send("PUT", app+"/tags", values{"tagIds": []int64{999999}}), 404)
	result = c.do("GET", app+"/tags", "", nil)
	if len(result.body["selected"].([]any)) != 2 {
		t.Fatal("failed update discarded assignments", result.raw)
	}
	c.wantStatus(c.send("PUT", app+"/tags", values{"tagIds": []any{id2}}), 204)
	tags, err := c.st.Tags(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if len(tags) != 2 {
		t.Fatal(tags)
	}
	for _, tag := range tags {
		if float64(tag.ID) == id1 {
			if len(tag.Resources) != 2 {
				t.Fatal("other resources changed", tag)
			}
		}
	}
	// Keep the response valid JSON even when no app tags are selected.
	c.wantStatus(c.send("PUT", app+"/tags", values{"tagIds": []int64{}}), 204)
	result = c.do("GET", app+"/tags", "", nil)
	if !json.Valid([]byte(result.raw)) || len(result.body["selected"].([]any)) != 0 {
		t.Fatal(result.raw)
	}
}
