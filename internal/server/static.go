package server

import (
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
)

// static serves the exported Next.js site: /login comes from login.html.
func static(panel fs.FS) http.Handler {
	isFile := func(name string) bool {
		info, err := fs.Stat(panel, name)
		return err == nil && !info.IsDir()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Only GET is supported.", http.StatusMethodNotAllowed)
			return
		}
		if !isFile("index.html") {
			http.Error(w, "The panel is not built. Run `make build`.", http.StatusServiceUnavailable)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if strings.HasPrefix(name, "settings/update/") && releaseKeyPattern.MatchString(strings.TrimPrefix(name, "settings/update/")) {
			name = "settings/update/view"
		}
		if name == "" {
			name = "index.html"
		}
		switch {
		case isFile(name):
			if strings.HasPrefix(name, "_next/static/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			}
		case isFile(name + ".html"):
			name += ".html"
		default:
			notFound(w, panel)
			return
		}
		serveFile(w, r, panel, name)
	})
}

// serveFile avoids http.ServeFileFS, which redirects every */index.html.
func serveFile(w http.ResponseWriter, r *http.Request, panel fs.FS, name string) {
	data, err := fs.ReadFile(panel, name)
	if err != nil {
		internalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", contentType(name, data))
	w.Write(data)
}

func notFound(w http.ResponseWriter, panel fs.FS) {
	data, err := fs.ReadFile(panel, "404.html")
	if err != nil {
		data = []byte("Page not found.")
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusNotFound)
	w.Write(data)
}

func contentType(name string, data []byte) string {
	if t := mime.TypeByExtension(path.Ext(name)); t != "" {
		return t
	}
	return http.DetectContentType(data)
}
