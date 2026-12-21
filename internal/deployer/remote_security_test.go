package deployer

import (
	"context"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"surn/internal/auth"
	"surn/internal/project"
	"surn/internal/store"
)

func TestRemoteDeployTreatsImageAsLiteralAndDoesNotPersistGitToken(t *testing.T) {
	ctx := t.Context()
	dir := t.TempDir()
	st, err := store.Open(filepath.Join(dir, "surn.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	p, err := st.CreateProject(ctx, "Security", "")
	if err != nil {
		t.Fatal(err)
	}
	node, err := st.CreateRemoteServer(ctx, store.RemoteServer{Name: "node", Provider: "manual", SealedAddress: []byte{}, SSHUser: "root", SSHPort: 22, TimeoutSec: 10, Timezone: "UTC"}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	node.SealedAddress, err = auth.Seal(dir, fmt.Sprintf("remote-server:%d:address", node.ID), []byte("192.0.2.1"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = st.UpdateRemoteServer(ctx, node.ID, node, time.Now()); err != nil {
		t.Fatal(err)
	}
	d := New(st, nil, nil, dir, Usual)
	image := "registry.example/app:$(printf INJECTED)"
	a, err := st.CreateApp(ctx, p.Environments[0].ID, project.App{Name: "test", SourceType: "image", Image: image, Port: 3000, ServerID: node.ID})
	if err != nil {
		t.Fatal(err)
	}
	dep, err := st.CreateDeployment(ctx, a.ID)
	if err != nil {
		t.Fatal(err)
	}
	log, err := d.createLog(dep.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer log.Close()
	var script string
	d.remoteRunner = func(_ context.Context, _ store.RemoteServer, _ string, body string, _ io.Writer) error {
		script = body
		return nil
	}
	if _, err = d.deployRemote(ctx, dep, a, nil, log); err != nil {
		t.Fatal(err)
	}
	// Execute only with a shell-function stand-in for Docker, inside a temp dir.
	body := strings.ReplaceAll(script, "/opt/surn/apps/"+strconv.FormatInt(a.ID, 10), filepath.Join(dir, "sandbox"))
	cmd := exec.CommandContext(ctx, "sh", "-c", "docker() { printf '%s\\n' \"$@\"; }\n"+body)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("mock remote script: %v %s", err, out)
	}
	if strings.Count(string(out), image) != 2 {
		t.Fatalf("image expanded instead of remaining literal: %s", out)
	}
	info, err := os.Stat(filepath.Join(dir, "sandbox", ".env"))
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("remote environment permissions: %v %v", info, err)
	}

	const token = "regression-token-not-a-real-secret"
	sealed, err := auth.Seal(dir, "github:token", []byte(token))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = st.CreateGitHubIntegration(ctx, store.GitHubIntegration{Name: "test", APIURL: "https://api.github.com", SealedToken: sealed}); err != nil {
		t.Fatal(err)
	}
	a.SourceType = "git"
	a.Repo = "https://github.com/example/repo"
	a.Branch = "main"
	if _, err = d.deployRemote(ctx, dep, a, nil, log); err != nil {
		t.Fatal(err)
	}
	encoded := base64.StdEncoding.EncodeToString([]byte("x-access-token:" + token))
	if strings.Contains(script, token) || strings.Contains(script, "https://x-access-token:") {
		t.Fatal("raw token embedded in repository URL")
	}
	if !strings.Contains(script, "GIT_CONFIG_COUNT=1") || !strings.Contains(script, "Authorization: Basic "+encoded) {
		t.Fatal("missing transient Git authentication")
	}
	gitMock := "git() { printf '%s\\n' \"${GIT_CONFIG_COUNT:-}\" > config-count; for last do :; done; printf '%s\\n' \"$last\" > last-argument; mkdir src; printf '%s\\n' \"$@\" > git-arguments; }\n"
	body = strings.ReplaceAll(script, "/opt/surn/apps/"+strconv.FormatInt(a.ID, 10), filepath.Join(dir, "git-sandbox"))
	cmd = exec.CommandContext(ctx, "sh", "-c", "docker() { :; }\n"+gitMock+body)
	out, err = cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("mock Git script: %v %s", err, out)
	}
	config, err := os.ReadFile(filepath.Join(dir, "git-sandbox", "config-count"))
	if err != nil || strings.TrimSpace(string(config)) != "1" {
		t.Fatalf("transient config not delivered: %q %v", config, err)
	}
	args, err := os.ReadFile(filepath.Join(dir, "git-sandbox", "git-arguments"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(args), token) || strings.Contains(string(args), encoded) || !strings.Contains(string(args), a.Repo) {
		t.Fatalf("secret reached persistent clone URL/arguments: %s", args)
	}
}

func TestShellLiteralPreservesMetacharacters(t *testing.T) {
	for _, input := range []string{"a'quoted", `$(printf unsafe)`, "`printf unsafe`", `x";printf unsafe`, "line\nvalue"} {
		out, err := exec.CommandContext(t.Context(), "sh", "-c", "printf '%s' "+shellLiteral(input)).Output()
		if err != nil || string(out) != input {
			t.Fatalf("literal changed: %q %q %v", input, out, err)
		}
	}
}
