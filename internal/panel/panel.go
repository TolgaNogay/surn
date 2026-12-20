// Package panel embeds the built web panel. `make build` fills dist.
package panel

import (
	"embed"
	"io/fs"
)

// Without "all:" the _next directory would be left out.
//
//go:embed all:dist
var dist embed.FS

func FS() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	return sub
}
