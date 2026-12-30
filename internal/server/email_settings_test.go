package server

import "testing"

func TestFirstEmailSettingsSaveWithoutResendKeySucceeds(t *testing.T) {
	c := newClient(t)
	c.register()
	c.wantStatus(c.send("PUT", "/api/settings/email", values{
		"deliveryMode": "smtp",
		"fromName":     "Surn",
		"fromAddress":  "noreply@example.com",
		"activeSmtpId": 1,
	}), 200)

	// Creating the first SMTP profile also persists default email settings.
	second := newClient(t)
	second.register()
	second.wantStatus(second.send("POST", "/api/settings/email/servers", values{"name": "Mail"}), 201)
}
