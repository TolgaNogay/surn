package server

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"testing"

	"surn/internal/backup"
)

func TestFullBackupLifecycleAPI(t *testing.T) {
	c, _ := newSite(t)

	// 1. Run full backup
	r := c.post("/api/settings/backup/full/run", values{
		"includeDb":      true,
		"includeSecrets": true,
		"includeMail":    false,
		"includeVolumes": false,
		"uploadToS3":     false,
	})
	c.wantStatus(r, 201)
	id := int64(r.body["id"].(float64))
	archive := r.body["archive"].(string)
	if r.body["status"] != "success" || id <= 0 {
		t.Fatalf("unexpected run response: %s", r.raw)
	}

	// 2. Overview lists it
	ov := c.do("GET", "/api/settings/backup/full", "", nil)
	c.wantStatus(ov, 200)
	if int(ov.body["totalExecutions"].(float64)) < 1 {
		t.Fatalf("expected execution in overview: %s", ov.raw)
	}

	// 3. Download archive
	dl := c.do("GET", fmt.Sprintf("/api/settings/backup/full/%d/download", id), "", nil)
	c.wantStatus(dl, 200)
	if len(dl.raw) == 0 {
		t.Fatalf("expected non-empty archive download")
	}

	// 4. Inspect uploaded archive
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile("file", archive)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(fw, bytes.NewReader([]byte(dl.raw))); err != nil {
		t.Fatal(err)
	}
	mw.Close()
	inspReply := c.do("POST", "/api/settings/backup/full/inspect", body.String(), map[string]string{"Content-Type": mw.FormDataContentType()})
	c.wantStatus(inspReply, 200)
	var insp backup.FullInspectResult
	if err := json.Unmarshal([]byte(inspReply.raw), &insp); err != nil {
		t.Fatal(err)
	}
	if !insp.Valid || insp.Manifest.Summary.Projects != 1 {
		t.Fatalf("unexpected inspect result: %+v", insp)
	}

	// 5. Create a second project after backup, then verify wrong password is rejected
	c.wantStatus(c.post("/api/projects", values{"name": "TempAfterBackup"}), 201)

	badRestore := c.post(fmt.Sprintf("/api/settings/backup/full/%d/restore", id), values{
		"password":       "wrong-password",
		"restoreDb":      true,
		"restoreSecrets": true,
	})
	c.wantStatus(badRestore, 422)

	// 6. Restore with valid password (reverts TempAfterBackup)
	okRestore := c.post(fmt.Sprintf("/api/settings/backup/full/%d/restore", id), values{
		"password":       password,
		"restoreDb":      true,
		"restoreSecrets": true,
	})
	c.wantStatus(okRestore, 200)

	// Verify TempAfterBackup was reverted and only 1 project remains
	ovAfter := c.do("GET", "/api/settings/backup/full", "", nil)
	c.wantStatus(ovAfter, 200)
	summary := ovAfter.body["summary"].(map[string]any)
	if int(summary["projects"].(float64)) != 1 {
		t.Fatalf("expected 1 project after restore, got %v", summary["projects"])
	}

	// 7. Delete execution
	del := c.do("DELETE", fmt.Sprintf("/api/settings/backup/full/%d", id), "", nil)
	c.wantStatus(del, 204)
}
