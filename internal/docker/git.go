package docker

import (
	"context"
	"io"
	"os"
	"strings"

	"surn/internal/command"
)

type Commit struct{ Hash, Message string }

// Checkout fetches the newest commit of a branch, or of the default one if it is empty,
// into dest, which must not exist yet.
func (d *Docker) Checkout(ctx context.Context, repo, branch, dest string, log io.Writer) (Commit, error) {
	// Nothing of this machine takes part: no settings, no saved passwords, no questions.
	env := []string{
		"PATH=" + os.Getenv("PATH"), "HOME=" + os.TempDir(), "LC_ALL=C",
		"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null",
		"GIT_TERMINAL_PROMPT=0", "GIT_ASKPASS=true", "GIT_ALLOW_PROTOCOL=" + d.GitProtocols,
	}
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
	out, err := command.Run(ctx, nil, env, "git", "-C", dest, "log", "-1", "--format=%H%n%s")
	hash, message, _ := strings.Cut(out, "\n")
	if runes := []rune(message); len(runes) > 200 {
		message = string(runes[:200])
	}
	return Commit{hash, message}, err
}
