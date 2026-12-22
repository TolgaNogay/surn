// Package command runs other programs such as docker and git.
package command

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Error is a program that ran and failed.
type Error struct {
	Name   string
	Stderr string // only the end of it
	Err    error
}

func (e *Error) Error() string { return fmt.Sprintf("%s: %v: %s", e.Name, e.Err, e.Stderr) }
func (e *Error) Unwrap() error { return e.Err }

// Run returns what the program printed. With a log, everything it prints also goes
// there while it runs. When ctx ends, the program gets 5 seconds to stop by itself.
func Run(ctx context.Context, log io.Writer, env []string, name string, args ...string) (string, error) {
	return RunInput(ctx, "", log, env, name, args...)
}

// RunInput is Run for a program that reads its standard input.
func RunInput(ctx context.Context, input string, log io.Writer, env []string, name string, args ...string) (string, error) {
	// Its own process group, so that Ctrl-C in a terminal reaches only surn.
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env = env
	if input != "" {
		cmd.Stdin = strings.NewReader(input)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	stdout, stderr := &tail{max: 1 << 20}, &tail{max: 4 << 10}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	if log != nil {
		log = &shared{w: log}
		cmd.Stdout, cmd.Stderr = io.MultiWriter(stdout, log), io.MultiWriter(stderr, log)
	}
	err := cmd.Run()
	if ctx.Err() != nil {
		if cmd.Process != nil {
			syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) // whatever it left behind
		}
		return "", context.Cause(ctx)
	}
	if err != nil {
		return "", &Error{Name: name, Stderr: strings.TrimSpace(stderr.String()), Err: err}
	}
	return strings.TrimSpace(stdout.String()), nil
}

// Stream transfers archives without buffering them in the panel process.
func Stream(ctx context.Context, in io.Reader, out io.Writer, env []string, name string, args ...string) error {
	return stream(ctx, in, out, false, env, name, args...)
}

// StreamCombined also captures stderr, for commands whose result is a log.
func StreamCombined(ctx context.Context, in io.Reader, out io.Writer, env []string, name string, args ...string) error {
	return stream(ctx, in, out, true, env, name, args...)
}

func stream(ctx context.Context, in io.Reader, out io.Writer, combined bool, env []string, name string, args ...string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env, cmd.Stdin, cmd.Stdout = env, in, out
	stderr := &tail{max: 4 << 10}
	cmd.Stderr = stderr
	if combined {
		output := &shared{w: out}
		cmd.Stdout = output
		cmd.Stderr = io.MultiWriter(stderr, output)
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	err := cmd.Run()
	if ctx.Err() != nil {
		if cmd.Process != nil {
			_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
		}
		return context.Cause(ctx)
	}
	if err != nil {
		return &Error{Name: name, Stderr: strings.TrimSpace(stderr.String()), Err: err}
	}
	return nil
}

// tail keeps the last max bytes.
type tail struct {
	bytes.Buffer
	max int
}

func (t *tail) Write(p []byte) (int, error) {
	t.Buffer.Write(p)
	if extra := t.Len() - t.max; extra > 0 {
		t.Next(extra)
	}
	return len(p), nil
}

// shared lets the two output streams of a program write to one log.
type shared struct {
	mu sync.Mutex
	w  io.Writer
}

func (s *shared) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.w.Write(p)
}
