package server

import "testing"

func TestUpdateSettingsRejectsInvalidCronValues(t *testing.T) {
	c, _ := newSite(t)
	update := func(checkFrequency, updateFrequency string) reply {
		return c.send("PUT", "/api/settings/updates", values{
			"channel":          "stable",
			"checkFrequency":   checkFrequency,
			"dockerRegistry":   "dockerhub",
			"automaticUpdates": "enabled",
			"updateFrequency":  updateFrequency,
		})
	}

	for _, tc := range []struct {
		check, update, field string
	}{
		{"99 * * * *", "18 0 * * *", "checkFrequency"},
		{"5-3 * * * *", "18 0 * * *", "checkFrequency"},
		{"0 * * * *", "18 25 * * *", "updateFrequency"},
	} {
		r := update(tc.check, tc.update)
		c.wantStatus(r, 422)
		fields, _ := r.body["fields"].(map[string]any)
		if fields[tc.field] == nil {
			t.Fatalf("cron %q/%q response = %s, want field %s", tc.check, tc.update, r.raw, tc.field)
		}
	}

	r := update("*/30 * * * *", "18 0 * * *")
	c.wantStatus(r, 200)
}
