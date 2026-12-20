package docker

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDetectNodeNextDockerfile(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "package.json"), []byte(`{
		"name": "sanalika",
		"scripts": {"build": "next build", "start": "next start"},
		"dependencies": {"next": "15.1.3"}
	}`), 0o644)
	os.WriteFile(filepath.Join(dir, "package-lock.json"), []byte("{}"), 0o644)

	kind, df, err := detectDockerfile(dir, BuildOpts{Env: map[string]string{"NEXT_PUBLIC_API": "https://api.example.com"}})
	if err != nil {
		t.Fatal(err)
	}
	if kind != "Next.js" {
		t.Errorf("kind = %q, want Next.js", kind)
	}
	for _, want := range []string{"FROM node:22-slim", "RUN npm ci || npm install", "ARG NEXT_PUBLIC_API", "RUN npm run build", "HOSTNAME=0.0.0.0", `CMD ["npm", "run", "start"]`} {
		if !strings.Contains(df, want) {
			t.Errorf("missing %q in:\n%s", want, df)
		}
	}

	_, secretDF, err := detectDockerfile(dir, BuildOpts{Env: map[string]string{"API_KEY": "123"}, UseSecrets: true})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(secretDF, "--mount=type=secret,id=API_KEY") {
		t.Errorf("missing secret mount in:\n%s", secretDF)
	}
}

func TestDetectStaticNodeAndGo(t *testing.T) {
	t.Parallel()
	spa := t.TempDir()
	os.WriteFile(filepath.Join(spa, "package.json"), []byte(`{"scripts": {"build": "vite build"}}`), 0o644)
	_, df, err := detectDockerfile(spa, BuildOpts{})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(df, "npm install -g serve") || !strings.Contains(df, "for d in dist out build") {
		t.Errorf("unexpected SPA dockerfile:\n%s", df)
	}

	goDir := t.TempDir()
	os.WriteFile(filepath.Join(goDir, "go.mod"), []byte("module app\n"), 0o644)
	kind, goDF, err := detectDockerfile(goDir, BuildOpts{})
	if err != nil || kind != "Go" || !strings.Contains(goDF, "go build -o /server .") {
		t.Errorf("go = %q, %v\n%s", kind, err, goDF)
	}

	empty := t.TempDir()
	if _, _, err := detectDockerfile(empty, BuildOpts{}); err != ErrNoDockerfile {
		t.Errorf("empty = %v, want ErrNoDockerfile", err)
	}
}
