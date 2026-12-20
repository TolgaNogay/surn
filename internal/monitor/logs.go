package monitor

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Entry struct {
	At           int64
	Source, Text string
	AppID        int64
}

// Journal keeps only recent process messages; never capture CLI setup links.
type Journal struct {
	mu    sync.Mutex
	lines []Entry
}

var System Journal

func (j *Journal) Write(p []byte) (int, error) {
	j.mu.Lock()
	defer j.mu.Unlock()
	j.lines = append(j.lines, Entry{At: time.Now().UnixMilli(), Source: "Surn", Text: strings.TrimSpace(string(p[:min(len(p), 4096)]))})
	if len(j.lines) > 500 {
		j.lines = j.lines[1:]
	}
	return len(p), nil
}
func (j *Journal) Since(from int64) []Entry {
	j.mu.Lock()
	defer j.mu.Unlock()
	rows := []Entry{}
	for _, e := range j.lines {
		if e.At >= from {
			rows = append(rows, e)
		}
	}
	return rows
}

// Bound memory even if an application writes very long lines.
type tail struct{ data []byte }

func (t *tail) Write(p []byte) (int, error) {
	const limit = 128 << 10
	t.data = append(t.data, p...)
	if len(t.data) > limit {
		t.data = t.data[len(t.data)-limit:]
	}
	return len(p), nil
}

func Docker(ctx context.Context, name string, from, until int64) ([]Entry, error) {
	since := strconv.FormatInt(from/1000, 10)
	args := []string{"logs", "--timestamps", "--since", since, "--until", strconv.FormatInt(until/1000+1, 10), "--tail", "500", name}
	if name == "" {
		args = []string{"events", "--since", since, "--until", strconv.FormatInt(until/1000, 10), "--format", "{{.TimeNano}} {{.Type}} {{.Action}} {{.Actor.Attributes.name}}"}
	}
	cmd := exec.CommandContext(ctx, "docker", args...)
	var out tail
	cmd.Stdout = &out
	cmd.Stderr = &out
	if err := cmd.Run(); err != nil {
		return nil, err
	}
	rows := []Entry{}
	for line := range strings.Lines(string(out.data)) {
		stamp, text, ok := strings.Cut(line, " ")
		if !ok {
			continue
		}
		var at int64
		if name == "" {
			ns, err := strconv.ParseInt(stamp, 10, 64)
			if err != nil {
				continue
			}
			at = ns / 1e6
		} else {
			when, err := time.Parse(time.RFC3339Nano, stamp)
			if err != nil {
				continue
			}
			at = when.UnixMilli()
		}
		if at >= from {
			rows = append(rows, Entry{At: at, Text: strings.TrimRight(text, "\r\n")})
		}
	}
	return rows, nil
}

// Older build files have no line timestamps. Group by deployment start.
func Build(dir string, id, at int64) ([]Entry, error) {
	f, err := os.Open(filepath.Join(dir, "logs", fmt.Sprintf("%d.log", id)))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return nil, err
	}
	data := make([]byte, min(info.Size(), 64<<10))
	_, err = f.ReadAt(data, info.Size()-int64(len(data)))
	if err != nil {
		return nil, err
	}
	if info.Size() > int64(len(data)) {
		_, data, _ = bytes.Cut(data, []byte("\n"))
	}
	rows := []Entry{}
	for line := range strings.Lines(string(data)) {
		rows = append(rows, Entry{At: at, Text: strings.TrimSuffix(line, "\n")})
	}
	return rows[max(0, len(rows)-500):], nil
}
