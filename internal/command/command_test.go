package command

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestRun(t *testing.T) {
	t.Parallel()
	var log bytes.Buffer
	out, err := Run(t.Context(), &log, nil, "/bin/sh", "-c", "echo out; echo err >&2")
	if err != nil || out != "out" || !strings.Contains(log.String(), "out\n") || !strings.Contains(log.String(), "err\n") {
		t.Errorf("%q, %v, log %q", out, err, log.String())
	}
	_, err = Run(t.Context(), nil, nil, "/bin/sh", "-c", "echo broken >&2; exit 3")
	var failed *Error
	if !errors.As(err, &failed) || failed.Stderr != "broken" {
		t.Errorf("err = %v", err)
	}
	if _, err := Run(t.Context(), nil, nil, "no-such-program"); err == nil {
		t.Error("no error for a missing program")
	}
}

func TestRunStopsWithItsChildren(t *testing.T) {
	t.Parallel()
	why := errors.New("why")
	ctx, cancel := context.WithCancelCause(t.Context())
	time.AfterFunc(100*time.Millisecond, func() { cancel(why) })
	start := time.Now()
	_, err := Run(ctx, nil, nil, "/bin/sh", "-c", "sleep 30 & sleep 30")
	if !errors.Is(err, why) || time.Since(start) > 3*time.Second {
		t.Errorf("err = %v after %v", err, time.Since(start))
	}
}
