package docker

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"os/exec"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"
)

var (
	ErrFileNotFound  = errors.New("file not found")
	ErrNotADirectory = errors.New("not a directory")
	ErrFileTooLarge  = errors.New("file too large")
)

// The container can lie about file sizes or produce arbitrary output. Bound
// bytes on the host as they arrive, rather than after an unbounded allocation.
type fileOutput struct {
	buffer   bytes.Buffer
	limit    int64
	exceeded bool
}

func (b *fileOutput) Len() int       { return b.buffer.Len() }
func (b *fileOutput) String() string { return b.buffer.String() }
func (b *fileOutput) Bytes() []byte  { return b.buffer.Bytes() }

func (b *fileOutput) Write(p []byte) (int, error) {
	remaining := max(int64(0), b.limit-int64(b.Len()))
	if int64(len(p)) > remaining {
		n, _ := b.buffer.Write(p[:remaining])
		b.exceeded = true
		return n, ErrFileTooLarge
	}
	return b.buffer.Write(p)
}

type ContainerFile struct {
	Name string `json:"name"`
	Kind string `json:"kind"` // dir, file, link
	Size int64  `json:"size"`
}

// CleanContainerPath normalizes an in-container absolute Unix path.
func CleanContainerPath(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		s = "/"
	}
	if len(s) > 512 || strings.ContainsFunc(s, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		return "", false
	}
	if !strings.HasPrefix(s, "/") {
		s = "/" + s
	}
	cleaned := path.Clean(s)
	if !strings.HasPrefix(cleaned, "/") {
		return "", false
	}
	return cleaned, true
}

const listFilesScript = `p="$1"
[ -e "$p" ] || exit 2
[ -d "$p" ] || exit 3
cd -- "$p" || exit 3
for f in .* *; do
  [ "$f" = "." ] || [ "$f" = ".." ] && continue
  if [ ! -e "$f" ] && [ ! -L "$f" ]; then continue; fi
  t="file"
  sz=0
  if [ -L "$f" ]; then
    t="link"
  elif [ -d "$f" ]; then
    t="dir"
  elif [ -f "$f" ]; then
    sz=$(wc -c < "$f" 2>/dev/null | tr -d '[:space:]')
    [ -z "$sz" ] && sz=0
  fi
  printf '%s\t%s\t%s\n' "$t" "$sz" "$f"
done`

// ListFiles lists directory entries inside a running deployment container.
func (d *Docker) ListFiles(ctx context.Context, deployment int64, dirPath string) ([]ContainerFile, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	clean, ok := CleanContainerPath(dirPath)
	if !ok {
		return nil, ErrFileNotFound
	}
	cmd := exec.CommandContext(ctx, "docker", "exec", d.container(deployment), "sh", "-c", listFilesScript, "_", clean)
	cmd.Env = dockerEnv()
	stdout, stderr := fileOutput{limit: 1 << 20}, fileOutput{limit: 64 << 10}
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if stdout.exceeded || stderr.exceeded {
		return nil, ErrFileTooLarge
	}
	if err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			switch ee.ExitCode() {
			case 2:
				return nil, ErrFileNotFound
			case 3:
				return nil, ErrNotADirectory
			}
		}
		return nil, err
	}
	entries := []ContainerFile{}
	for line := range strings.Lines(stdout.String()) {
		line = strings.TrimRight(line, "\r\n")
		parts := strings.SplitN(line, "\t", 3)
		if len(parts) != 3 || parts[2] == "" {
			continue
		}
		sz, _ := strconv.ParseInt(parts[1], 10, 64)
		entries = append(entries, ContainerFile{Name: parts[2], Kind: parts[0], Size: sz})
	}
	slices.SortFunc(entries, func(a, b ContainerFile) int {
		if (a.Kind == "dir") != (b.Kind == "dir") {
			if a.Kind == "dir" {
				return -1
			}
			return 1
		}
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return entries, nil
}

const readFileScript = `p="$1"
max="$2"
[ -e "$p" ] || exit 2
[ -f "$p" ] && [ ! -d "$p" ] || exit 3
sz=$(wc -c < "$p" 2>/dev/null | tr -d '[:space:]')
[ -z "$sz" ] && sz=0
[ "$sz" -le "$max" ] || exit 4
cat -- "$p"`

// ReadFile reads a single regular file from inside a running deployment container up to maxBytes.
func (d *Docker) ReadFile(ctx context.Context, deployment int64, filePath string, maxBytes int64) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	clean, ok := CleanContainerPath(filePath)
	if !ok {
		return nil, ErrFileNotFound
	}
	cmd := exec.CommandContext(ctx, "docker", "exec", d.container(deployment), "sh", "-c", readFileScript, "_", clean, strconv.FormatInt(maxBytes, 10))
	cmd.Env = dockerEnv()
	stdout, stderr := fileOutput{limit: maxBytes}, fileOutput{limit: 64 << 10}
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if stdout.exceeded || stderr.exceeded {
		return nil, ErrFileTooLarge
	}
	if err != nil {
		var ee *exec.ExitError
		if errors.As(err, &ee) {
			switch ee.ExitCode() {
			case 2:
				return nil, ErrFileNotFound
			case 3:
				return nil, ErrNotADirectory
			case 4:
				return nil, ErrFileTooLarge
			}
		}
		return nil, err
	}
	if int64(stdout.Len()) > maxBytes {
		return nil, ErrFileTooLarge
	}
	return stdout.Bytes(), nil
}
