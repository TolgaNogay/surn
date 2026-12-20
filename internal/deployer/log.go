package deployer

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"
)

const (
	maxLog   = 5 << 20   // of one deployment
	maxChunk = 256 << 10 // of one answer to the panel
)

// Colors and cursor movements, which mean nothing outside of a terminal.
var escapes = regexp.MustCompile(`\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)?|[@-Z\\-_])`)

// logFile holds what happened during one deployment, as whole lines of plain text.
type logFile struct {
	f       *os.File
	written int
	line    []byte
	secrets []string
}

func (l *logFile) setSecrets(values []string) {
	l.secrets = prepareSecrets(values)
}

func prepareSecrets(values []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, raw := range values {
		for _, part := range strings.Split(raw, "\n") {
			if len(part) < 3 || seen[part] {
				continue
			}
			seen[part] = true
			out = append(out, part)
		}
	}
	slices.SortFunc(out, func(a, b string) int {
		if len(a) != len(b) {
			return len(b) - len(a)
		}
		return strings.Compare(a, b)
	})
	return out
}

func maskSecrets(text string, secrets []string) string {
	for _, s := range secrets {
		text = strings.ReplaceAll(text, s, "••••••••")
	}
	return text
}

func (d *Deployer) logPath(id int64) string {
	return filepath.Join(d.dataDir, "logs", fmt.Sprintf("%d.log", id))
}

func (d *Deployer) createLog(id int64) (*logFile, error) {
	if err := os.MkdirAll(filepath.Join(d.dataDir, "logs"), 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(d.logPath(id), os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	return &logFile{f: f}, err
}

func (l *logFile) Write(p []byte) (int, error) {
	l.line = append(l.line, p...)
	for {
		i := bytes.IndexByte(l.line, '\n')
		if i < 0 {
			if len(l.line) < 64<<10 {
				return len(p), nil
			}
			i = len(l.line) - 1
		}
		l.put(string(l.line[:i+1]))
		l.line = l.line[i+1:]
	}
}

func (l *logFile) put(line string) {
	if l.written > maxLog {
		return
	}
	line = strings.TrimRight(line, "\r\n")
	line = line[strings.LastIndexByte(line, '\r')+1:] // a progress bar draws over itself
	line = strings.ToValidUTF8(escapes.ReplaceAllString(line, ""), "\uFFFD") + "\n"
	line = maskSecrets(line, l.secrets)
	if l.written += len(line); l.written > maxLog {
		line = "The log is too long, the rest is left out.\n"
	}
	l.f.WriteString(line) // a full disk must not stop the deployment by itself
}

// step starts a new part of the log.
func (l *logFile) step(format string, args ...any) { fmt.Fprintf(l, "==> "+format+"\n", args...) }

func (l *logFile) Close() error {
	if len(l.line) > 0 {
		l.put(string(l.line))
	}
	return l.f.Close()
}

// Log returns a part of the log, and where the next one starts. It is empty at the end.
func (d *Deployer) Log(id, from int64) (text string, next int64, err error) {
	f, err := os.Open(d.logPath(id))
	if errors.Is(err, fs.ErrNotExist) {
		return "", 0, nil // still waiting, or removed
	}
	if err != nil {
		return "", from, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.NewSectionReader(f, max(from, 0), maxChunk))
	for len(data) > 0 && !utf8.Valid(data[max(0, len(data)-utf8.UTFMax):]) && !utf8.Valid(data) {
		data = data[:len(data)-1] // a letter that is cut in two comes with the next part
	}
	return string(data), max(from, 0) + int64(len(data)), err
}
