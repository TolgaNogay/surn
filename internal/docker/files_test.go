package docker

import "testing"

func TestCleanContainerPath(t *testing.T) {
	t.Parallel()
	for input, want := range map[string]string{
		"":              "/",
		"/":             "/",
		"/app/data/":    "/app/data",
		"app/sub/../a":  "/app/a",
		"/../../etc":    "/etc",
	} {
		got, ok := CleanContainerPath(input)
		if !ok || got != want {
			t.Errorf("CleanContainerPath(%q) = %q, %v; want %q", input, got, ok, want)
		}
	}
	for _, bad := range []string{"/a\x00b", "/a\nb"} {
		if _, ok := CleanContainerPath(bad); ok {
			t.Errorf("CleanContainerPath(%q) should fail", bad)
		}
	}
}
