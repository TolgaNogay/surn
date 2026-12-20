package server

import (
	"bytes"
	"image"
	"image/jpeg"
	"image/png"
	"net/http/cookiejar"
	"strings"
	"testing"
)

func photo(t *testing.T, size int) string {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, image.NewGray(image.Rect(0, 0, size, size)), nil); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

var jpegType = map[string]string{"Content-Type": "image/jpeg"}

func TestAvatarUpload(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	c.wantStatus(c.do("GET", "/api/avatar", "", nil), 404)
	// Anything behind the picture must not be stored or served.
	r := c.do("PUT", "/api/avatar", photo(t, 256)+"<script>alert(1)</script>", jpegType)
	c.wantStatus(r, 200)
	first, _ := r.body["avatar"].(string)
	if !strings.HasPrefix(first, "/api/avatar?v=") || r.body["username"] != "ada" {
		t.Fatalf("upload = %s", r.raw)
	}
	if me := c.do("GET", "/api/me", "", nil); me.body["avatar"] != first {
		t.Errorf("me = %s", me.raw)
	}
	got := c.do("GET", first, "", nil)
	c.wantStatus(got, 200)
	if got.header.Get("Content-Type") != "image/jpeg" || strings.Contains(got.raw, "script") {
		t.Errorf("type %q, script inside: %v", got.header.Get("Content-Type"), strings.Contains(got.raw, "script"))
	}
	if img, err := jpeg.Decode(strings.NewReader(got.raw)); err != nil || img.Bounds().Dx() != 256 {
		t.Errorf("served photo: %v", err)
	}
	if r := c.do("PUT", "/api/avatar", photo(t, 100), jpegType); r.body["avatar"] == first {
		t.Error("a new photo has the old address, so browsers would keep the old one")
	}
	r = c.do("DELETE", "/api/avatar", "", nil)
	c.wantStatus(r, 200)
	if r.body["avatar"] != "" {
		t.Errorf("delete = %s", r.raw)
	}
	c.wantStatus(c.do("GET", "/api/avatar", "", nil), 404)
}

func TestAvatarRejects(t *testing.T) {
	t.Parallel()
	c := newClient(t)
	c.register()
	var pic bytes.Buffer
	png.Encode(&pic, image.NewGray(image.Rect(0, 0, 8, 8)))
	c.wantStatus(c.do("PUT", "/api/avatar", photo(t, 8), map[string]string{"Content-Type": "text/html"}), 415)
	for name, body := range map[string]string{
		"not a picture": "<svg onload=alert(1)>", "png": pic.String(), "cut off": photo(t, 256)[:300],
		"too wide": photo(t, 513), "too big": strings.Repeat("a", 2<<20),
	} {
		if r := c.do("PUT", "/api/avatar", body, jpegType); r.status != 400 {
			t.Errorf("%s: %d %s", name, r.status, r.raw)
		}
	}
	c.wantStatus(c.do("GET", "/api/avatar", "", nil), 404)

	c.do("PUT", "/api/avatar", photo(t, 8), jpegType)
	c.http.Jar, _ = cookiejar.New(nil)
	c.wantStatus(c.do("GET", "/api/avatar", "", nil), 401)
	c.wantStatus(c.do("PUT", "/api/avatar", photo(t, 8), jpegType), 401)
	c.wantStatus(c.do("DELETE", "/api/avatar", "", nil), 401)
}
