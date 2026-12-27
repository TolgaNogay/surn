package docker

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"regexp"
	"strings"

	"surn/internal/command"
)

type Commit struct{ Hash, Message string }

var commitPattern = regexp.MustCompile(`^[0-9a-fA-F]{7,64}$`)

func (d *Docker) gitEnv() []string {
	// Nothing of this machine takes part: no settings, no saved passwords, no questions.
	return []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + os.TempDir(), "LC_ALL=C",
		"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null",
		"GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=true", "GIT_ALLOW_PROTOCOL=" + d.GitProtocols,
	}
}

func shQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

// Checkout fetches the newest commit of a branch, or of the default one if it is empty,
// into dest, which must not exist yet.
func (d *Docker) Checkout(ctx context.Context, repo, branch, dest string, log io.Writer) (Commit, error) {
	return checkoutBranchWithEnv(ctx, d.gitEnv(), repo, branch, dest, log)
}

// CheckoutCommit fetches a specific commit SHA from repo into dest, which must not exist yet.
func (d *Docker) CheckoutCommit(ctx context.Context, repo, commit, dest string, log io.Writer) (Commit, error) {
	return checkoutCommitWithEnv(ctx, d.gitEnv(), repo, commit, dest, log)
}

// CheckoutWithSSH checks out a branch or commit using an isolated SSH deploy key file.
func (d *Docker) CheckoutWithSSH(ctx context.Context, repo, ref, dest, privateKeyPEM, knownHosts string, isCommit bool, log io.Writer) (Commit, error) {
	tmp, err := os.CreateTemp("", "surn-ssh-key-*")
	if err != nil {
		return Commit{}, err
	}
	keyPath := tmp.Name()
	defer os.Remove(keyPath)
	if err := tmp.Chmod(0o600); err != nil {
		tmp.Close()
		return Commit{}, err
	}
	if _, err := tmp.WriteString(privateKeyPEM); err != nil {
		tmp.Close()
		return Commit{}, err
	}
	if err := tmp.Close(); err != nil {
		return Commit{}, err
	}

	protos := "ssh"
	if d.GitProtocols != "" && !strings.Contains(":"+d.GitProtocols+":", ":ssh:") {
		protos = d.GitProtocols + ":ssh"
	}
	sshCmd := fmt.Sprintf("ssh -i %s -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=%s -o BatchMode=yes",
		shQuote(keyPath), shQuote(knownHosts))
	env := []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + os.TempDir(), "LC_ALL=C",
		"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null",
		"GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=true",
		"GIT_ALLOW_PROTOCOL=" + protos,
		"GIT_SSH_COMMAND=" + sshCmd,
	}
	if isCommit {
		return checkoutCommitWithEnv(ctx, env, repo, ref, dest, log)
	}
	return checkoutBranchWithEnv(ctx, env, repo, ref, dest, log)
}

// CheckoutWithToken checks out a private HTTPS repository using a Bearer/Basic extraheader without embedding secrets in URLs.
func (d *Docker) CheckoutWithToken(ctx context.Context, repo, ref, dest, username, token string, isCommit bool, log io.Writer) (Commit, error) {
	u, err := url.Parse(repo)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return Commit{}, fmt.Errorf("invalid repository URL")
	}
	basic := base64.StdEncoding.EncodeToString([]byte(username + ":" + token))
	env := append(d.gitEnv(),
		"GIT_CONFIG_COUNT=1",
		fmt.Sprintf("GIT_CONFIG_KEY_0=http.%s://%s/.extraheader", u.Scheme, u.Host),
		"GIT_CONFIG_VALUE_0=Authorization: Basic "+basic,
	)
	if isCommit {
		return checkoutCommitWithEnv(ctx, env, repo, ref, dest, log)
	}
	return checkoutBranchWithEnv(ctx, env, repo, ref, dest, log)
}

func checkoutBranchWithEnv(ctx context.Context, env []string, repo, branch, dest string, log io.Writer) (Commit, error) {
	args := []string{"-c", "credential.helper=", "-c", "core.hooksPath=/dev/null", "clone", "--depth", "1", "--single-branch", "--no-tags"}
	if branch != "" {
		args = append(args, "--branch="+branch)
	}
	_, err := command.Run(ctx, log, env, "git", append(args, "--", repo, dest)...)
	if err != nil {
		if strings.Contains(err.Error(), "Remote branch "+branch+" not found") {
			err = ErrNoBranch
		}
		return Commit{}, err
	}
	return readCommit(ctx, env, dest)
}

func checkoutCommitWithEnv(ctx context.Context, env []string, repo, commit, dest string, log io.Writer) (Commit, error) {
	if !commitPattern.MatchString(commit) {
		return Commit{}, fmt.Errorf("invalid commit hash %q", commit)
	}
	if _, err := command.Run(ctx, log, env, "git", "init", "-q", dest); err != nil {
		return Commit{}, err
	}
	if _, err := command.Run(ctx, log, env, "git", "-C", dest, "remote", "add", "origin", "--", repo); err != nil {
		return Commit{}, err
	}
	ref := "FETCH_HEAD"
	_, err := command.Run(ctx, log, env, "git", "-C", dest, "-c", "credential.helper=", "-c", "core.hooksPath=/dev/null",
		"fetch", "--depth", "1", "--no-tags", "origin", commit)
	if err != nil {
		msg := err.Error()
		if ctx.Err() != nil || strings.Contains(msg, "Authentication") || strings.Contains(msg, "terminal prompts") ||
			strings.Contains(msg, "not allowed") || strings.Contains(msg, "Repository not found") || strings.Contains(msg, "does not appear to be a git repository") ||
			strings.Contains(msg, "Permission denied") {
			return Commit{}, err
		}
		// Some git servers and local file:// remotes reject fetching non-tip SHAs with --depth 1.
		if _, fullErr := command.Run(ctx, log, env, "git", "-C", dest, "-c", "credential.helper=", "-c", "core.hooksPath=/dev/null",
			"fetch", "--no-tags", "origin"); fullErr != nil {
			return Commit{}, fullErr
		}
		ref = commit
	}
	if _, err := command.Run(ctx, log, env, "git", "-C", dest, "-c", "core.hooksPath=/dev/null", "checkout", "-q", "--detach", ref); err != nil {
		return Commit{}, err
	}
	got, err := readCommit(ctx, env, dest)
	if err != nil {
		return Commit{}, err
	}
	if !strings.HasPrefix(strings.ToLower(got.Hash), strings.ToLower(commit)) {
		return Commit{}, errors.New("checked out commit did not match requested commit")
	}
	return got, nil
}

func readCommit(ctx context.Context, env []string, dest string) (Commit, error) {
	out, err := command.Run(ctx, nil, env, "git", "-C", dest, "log", "-1", "--format=%H%n%s")
	hash, message, _ := strings.Cut(out, "\n")
	if runes := []rune(message); len(runes) > 200 {
		message = string(runes[:200])
	}
	return Commit{hash, message}, err
}
