package project

import (
	"strings"
	"testing"
)

func TestCleanName(t *testing.T) {
	if got, msg := CleanName("  Müşteri   siteleri "); got != "Müşteri siteleri" || msg != "" {
		t.Errorf("got %q, %q", got, msg)
	}
	for _, bad := range []string{"", "   ", "a\x00b", "a\u202eb", strings.Repeat("ş", 61)} {
		if _, msg := CleanName(bad); msg == "" {
			t.Errorf("name %q accepted", bad)
		}
	}
}

func TestImageReferencesAndSSHUsersRejectCommandSyntax(t *testing.T) {
	for _, good := range []string{"nginx:alpine", "ghcr.io/example/app:V2", "localhost:5000/team/app", "repo/image@sha256:" + strings.Repeat("a", 64)} {
		if !validImageRef(good) {
			t.Errorf("valid image rejected: %q", good)
		}
	}
	for _, bad := range []string{`nginx:$(printf x)`, `nginx:\x60printf-x\x60`, `nginx;id`, `nginx'quoted`, `nginx\\x`, `--help`} {
		if validImageRef(bad) {
			t.Errorf("command syntax accepted: %q", bad)
		}
	}
	for _, good := range []string{"root", "ubuntu", "_service", "deploy-user", "service.user"} {
		if !ValidSSHUser(good) {
			t.Errorf("valid SSH user rejected: %q", good)
		}
	}
	for _, bad := range []string{"-oProxyCommand=id", "user@host", "name;id", "name\nroot", "$(id)", "a`id`", ""} {
		if ValidSSHUser(bad) {
			t.Errorf("invalid SSH user accepted: %q", bad)
		}
	}
}

func TestCleanDescription(t *testing.T) {
	for typed, want := range map[string]string{"": "", "  ": "", " ilk\nsatır ": "ilk satır", strings.Repeat("ş", 200): strings.Repeat("ş", 200)} {
		if got, wrong := CleanDescription(typed); got != want || wrong != "" {
			t.Errorf("%q: got %q, %q", typed, got, wrong)
		}
	}
	for _, bad := range []string{strings.Repeat("ş", 201), "a\x00b"} {
		if _, wrong := CleanDescription(bad); wrong == "" {
			t.Errorf("%q accepted", bad)
		}
	}
}

func TestCleanSlug(t *testing.T) {
	if got, msg := CleanSlug(" Production "); got != "production" || msg != "" {
		t.Errorf("got %q, %q", got, msg)
	}
	for _, ok := range []string{"a", "web-2", "0x", strings.Repeat("a", 40)} {
		if _, msg := CleanSlug(ok); msg != "" {
			t.Errorf("%q: %s", ok, msg)
		}
	}
	for _, bad := range []string{"", "-a", "a-", "a b", "a_b", "a/b", "../x", "çay", "a\nb", strings.Repeat("a", 41)} {
		if _, msg := CleanSlug(bad); msg == "" {
			t.Errorf("%q accepted", bad)
		}
	}
}

// These values end up in git and proxy settings later, so nothing may change their meaning there.
func TestAppClean(t *testing.T) {
	good := App{Name: "web", Repo: "https://github.com/ada/web", Branch: "main", Domain: "", Port: 3000, Kind: "application", SourceType: "git", HealthMode: "http"}
	if got, fields := good.Clean(); len(fields) != 0 || got != good {
		t.Errorf("got %+v, %v", got, fields)
	}
	typed := App{Name: " Web ", Repo: " https://github.com/ada/web.git/ ", Branch: " feature/a_b.1 ", Domain: " HTTPS://Www.Example.COM/ ", Port: 80}
	want := App{Name: "web", Repo: "https://github.com/ada/web.git", Branch: "feature/a_b.1", Domain: "www.example.com", Port: 80, Kind: "application", SourceType: "git", HealthMode: "http"}
	if got, fields := typed.Clean(); len(fields) != 0 || got != want {
		t.Errorf("got %+v, %v", got, fields)
	}
	if got, _ := (App{Name: "web", Repo: good.Repo}).Clean(); got.Branch != "" || got.Port != 3000 || got.SourceType != "git" || got.Kind != "application" {
		t.Errorf("defaults = %+v", got)
	}
	if got, fields := (App{Name: "pg", Kind: "database", SourceType: "image", Image: "postgres:16-alpine", Port: 5432}).Clean(); len(fields) != 0 || got.HealthMode != "tcp" {
		t.Errorf("database clean = %+v, fields = %v", got, fields)
	}
	if _, fields := (App{Name: "badimg", SourceType: "image", Image: "bad image", Port: 80}).Clean(); fields["image"] != "image_invalid" {
		t.Errorf("bad image fields = %v", fields)
	}
	if _, fields := (App{Name: "badcomp", SourceType: "compose", ComposeYAML: " ", Port: 80}).Clean(); fields["composeYaml"] != "compose_invalid" {
		t.Errorf("bad compose fields = %v", fields)
	}
	change := map[string]func(*App, string){
		"name":        func(a *App, v string) { a.Name = v },
		"repo":        func(a *App, v string) { a.Repo = v },
		"description": func(a *App, v string) { a.Description = v },
		"branch":      func(a *App, v string) { a.Branch = v },
		"domain":      func(a *App, v string) { a.Domain = v },
	}
	for field, values := range map[string][]string{
		"name": {"", "a b", "-x"},
		"repo": {"", "github.com/ada/web", "http://github.com/ada/web", "git@github.com:ada/web.git", "file:///etc", "ext::sh -c id",
			"https://user:token@github.com/ada/web", "https://github.com/ada", "https://github.com/ada/web?x=1", "https://github.com/ada/web#x",
			"https://github.com/ada/../x", "https://github.com/ada/--upload-pack", "https://github.com/ada/we b", "https://github.com/ada/w%0ab", "https:///ada/web"},
		"description": {"a\x00b"},
		"branch":      {"-x", "--upload-pack=x", "a..b", "a b", "a//b", "a/", "/a", "a.lock", "a~1", "a:b", "a\nb", "a.", "a@{1}"},
		"domain":      {"localhost", "a b.com", "-a.com", "a-.com", "a..com", "example.com/x", "example.com:80", "*.example.com", "a.com {", "a.com\nb", "1.2.3.4", strings.Repeat("a", 64) + ".com"},
	} {
		for _, v := range values {
			a := good
			change[field](&a, v)
			if _, fields := a.Clean(); fields[field] == "" || len(fields) != 1 {
				t.Errorf("%s %q: fields = %v", field, v, fields)
			}
		}
	}
	for _, port := range []int{-1, 65536} {
		a := good
		a.Port = port
		if _, fields := a.Clean(); fields["port"] == "" {
			t.Errorf("port %d accepted", port)
		}
	}
}

func TestVariableClean(t *testing.T) {
	if v, fields := (Variable{" _a1 ", " x\r\ny "}).Clean(); len(fields) != 0 || v != (Variable{"_a1", " x\ny "}) {
		t.Errorf("got %q, %v", v, fields)
	}
	for _, name := range []string{"", "1A", "A-B", "A B", "A=B", "A\nB", "Ş", "#A", "PORT"} {
		if _, fields := (Variable{name, ""}).Clean(); fields["name"] == "" {
			t.Errorf("name %q accepted", name)
		}
	}
	for _, value := range []string{"a\x00b", "\xff", strings.Repeat("x", 33<<10)} {
		if _, fields := (Variable{"A", value}).Clean(); fields["value"] == "" {
			t.Errorf("value %.10q accepted", value)
		}
	}
}

func TestAppCleanSSHAndOperationsValidation(t *testing.T) {
	sshApp := App{Name: "web", Repo: "git@github.com:ada/private-repo.git", Branch: "main", Port: 3000, SSHKeyID: 1}
	if got, fields := sshApp.Clean(); len(fields) != 0 || got.SSHKeyID != 1 {
		t.Fatalf("SSH app rejected: %+v %v", got, fields)
	}
	sshScheme := App{Name: "web", Repo: "ssh://git@gitlab.com/ada/private-repo.git", Port: 3000, SSHKeyID: 2}
	if _, fields := sshScheme.Clean(); len(fields) != 0 {
		t.Fatalf("ssh:// repo rejected: %v", fields)
	}
	for _, bad := range []string{"ssh://git@github.com/ada/../x", "git@bad host:ada/repo", "ssh://-oProxyCommand=x@host/a/b", "ext::sh -c id"} {
		a := sshApp
		a.Repo = bad
		if _, fields := a.Clean(); fields["repo"] == "" {
			t.Errorf("unsafe SSH repo %q accepted", bad)
		}
	}

	if got, code := CleanMountPath("/data/uploads/"); got != "/data/uploads" || code != "" {
		t.Errorf("CleanMountPath = %q, %q", got, code)
	}
	for _, badMount := range []string{"", "relative", "/", "/etc", "/var/run/docker.sock", "/data/../etc", "/data:ro", "/data a"} {
		if _, code := CleanMountPath(badMount); code == "" {
			t.Errorf("bad mount %q accepted", badMount)
		}
	}

	if p, to, fields := CleanHealth("/api/health", 15); p != "/api/health" || to != 15 || len(fields) != 0 {
		t.Errorf("CleanHealth = %q %d %v", p, to, fields)
	}
	if _, _, fields := CleanHealth("no-slash", 2); fields["healthPath"] == "" || fields["healthTimeout"] == "" {
		t.Errorf("expected health errors, got %v", fields)
	}

	if fields := CleanLimits(512, 1.5, 256); len(fields) != 0 {
		t.Errorf("valid limits rejected: %v", fields)
	}
	if fields := CleanLimits(16, -1, 10); len(fields) != 3 {
		t.Errorf("invalid limits accepted: %v", fields)
	}
}
