package server

import (
	"crypto/sha256"
	"encoding/base64"
	"io/fs"
	"path"
	"regexp"
	"strings"
)

var inlineScript = regexp.MustCompile(`(?s)<script[^>]*>(.*?)</script>`)

// contentPolicy allows the panel's own files and, by hash, the inline scripts
// that Next.js put into its pages at build time. Anything injected later is blocked.
func contentPolicy(panel fs.FS) string {
	scripts := "script-src 'self'"
	seen := map[string]bool{}
	fs.WalkDir(panel, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || path.Ext(name) != ".html" {
			return nil
		}
		page, err := fs.ReadFile(panel, name)
		if err != nil {
			return nil
		}
		for _, m := range inlineScript.FindAllSubmatch(page, -1) {
			if len(m[1]) == 0 { // loaded with src
				continue
			}
			sum := sha256.Sum256(m[1])
			hash := base64.StdEncoding.EncodeToString(sum[:])
			if !seen[hash] {
				seen[hash] = true
				scripts += " 'sha256-" + hash + "'"
			}
		}
		return nil
	})
	return strings.Join([]string{
		"default-src 'self'", scripts, "style-src 'self'", "img-src 'self' data:",
		"object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self' https://github.com",
	}, "; ")
}
