package server

import (
	"net/http"
	"testing"
)

func TestUpdateJobRequiresPasswordAndRejectsUnsupportedInstall(t *testing.T) {
	c, _ := newSite(t)
	status := c.do("GET", "/api/update-job", "", nil)
	c.wantStatus(status, http.StatusOK)
	if status.body["supported"] != false {
		t.Fatalf("unexpected support: %s", status.raw)
	}
	wrong := c.post("/api/update-job", values{"releaseId": releaseKey(testFutureRelease), "password": "wrong"})
	c.wantStatus(wrong, http.StatusUnprocessableEntity)
	old := c.post("/api/update-job", values{"releaseId": releaseKey("0.1.0"), "password": password})
	c.wantStatus(old, http.StatusUnprocessableEntity)
	unsupported := c.post("/api/update-job", values{"releaseId": releaseKey(testFutureRelease), "password": password})
	c.wantStatus(unsupported, http.StatusConflict)
	if unsupported.body["error"] != "update_unsupported" {
		t.Fatalf("unexpected error: %s", unsupported.raw)
	}
}
