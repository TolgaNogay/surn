package docker

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
)

func TestCleanContainerPath(t *testing.T) {
	t.Parallel()
	for input, want := range map[string]string{
		"":             "/",
		"/":            "/",
		"/app/data/":   "/app/data",
		"app/sub/../a": "/app/a",
		"/../../etc":   "/etc",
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

func TestFileOutputBoundsBeforeBuffering(t *testing.T) {
	b := fileOutput{limit: 16}
	if n, err := b.Write([]byte("small")); n != 5 || err != nil {
		t.Fatalf("small write: %d %v", n, err)
	}
	if n, err := b.Write(make([]byte, 1<<20)); n != 11 || !errors.Is(err, ErrFileTooLarge) {
		t.Fatalf("oversize: %d %v", n, err)
	}
	if b.Len() != 16 || !b.exceeded {
		t.Fatalf("unbounded output: %d", b.Len())
	}
}

func TestContainerReadsCapUntrustedProcessOutput(t *testing.T) {
	dir := t.TempDir()
	// Ignore the requested path/size, as a compromised container executable can.
	if err := os.WriteFile(filepath.Join(dir, "docker"), []byte("#!/bin/sh\nprintf '%0200000d' 0\n"), 0755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	d := New("test")
	data, err := d.ReadFile(t.Context(), 1, "/growing-file", 1024)
	if !errors.Is(err, ErrFileTooLarge) || len(data) != 0 {
		t.Fatalf("got %d bytes, %v", len(data), err)
	}
	limited := fileOutput{limit: 3}
	if _, err := io.WriteString(&limited, "1234"); !errors.Is(err, ErrFileTooLarge) {
		t.Fatal(err)
	}
}
