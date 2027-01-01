package version

import (
	"regexp"
	"strings"
)

const Current = "0.4.91"

var pattern = regexp.MustCompile(`^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-([0-9A-Za-z-]+\.)*[0-9A-Za-z-]+)?(\+([0-9A-Za-z-]+\.)*[0-9A-Za-z-]+)?$`)

// Compare numeric components numerically, and prereleases below the final release.
func Newer(latest, current string) bool {
	latest, current = strings.TrimPrefix(latest, "v"), strings.TrimPrefix(current, "v")
	if !pattern.MatchString(latest) || !pattern.MatchString(current) {
		return false
	}
	l, _, _ := strings.Cut(latest, "+")
	c, _, _ := strings.Cut(current, "+")
	lcore, lpre, _ := strings.Cut(l, "-")
	ccore, cpre, _ := strings.Cut(c, "-")
	numeric := func(s string) bool { return strings.Trim(s, "0123456789") == "" }
	compareNumber := func(a, b string) int {
		a, b = strings.TrimLeft(a, "0"), strings.TrimLeft(b, "0")
		if len(a) != len(b) {
			if len(a) > len(b) {
				return 1
			}
			return -1
		}
		return strings.Compare(a, b)
	}
	lparts, cparts := strings.Split(lcore, "."), strings.Split(ccore, ".")
	for i := range lparts {
		if cmp := compareNumber(lparts[i], cparts[i]); cmp != 0 {
			return cmp > 0
		}
	}
	if lpre == "" || cpre == "" {
		return lpre == "" && cpre != ""
	}
	lparts, cparts = strings.Split(lpre, "."), strings.Split(cpre, ".")
	for i := 0; i < min(len(lparts), len(cparts)); i++ {
		a, b := lparts[i], cparts[i]
		cmp := strings.Compare(a, b)
		if numeric(a) && numeric(b) {
			cmp = compareNumber(a, b)
		} else if numeric(a) {
			cmp = -1
		} else if numeric(b) {
			cmp = 1
		}
		if cmp != 0 {
			return cmp > 0
		}
	}
	return len(lparts) > len(cparts)
}
