package updater

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const maxBinary = 128 << 20

var safeVersion = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+(-[A-Za-z0-9.-]+)?(\+[A-Za-z0-9.-]+)?$`)

func (m *Manager) download(ctx context.Context, address string, dst io.Writer, limit int64) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Surn/"+m.current)
	resp, err := m.client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("download HTTP %d", resp.StatusCode)
	}
	n, err := io.Copy(dst, io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return err
	}
	if n > limit {
		return errors.New("download too large")
	}
	return nil
}

func checksum(text, asset string) (string, error) {
	var found string
	for _, line := range strings.Split(text, "\n") {
		parts := strings.Fields(line)
		if len(parts) != 2 || strings.TrimPrefix(parts[1], "*") != asset {
			continue
		}
		if found != "" {
			return "", errors.New("duplicate checksum")
		}
		raw, err := hex.DecodeString(parts[0])
		if err != nil || len(raw) != sha256.Size {
			return "", errors.New("invalid checksum")
		}
		found = strings.ToLower(parts[0])
	}
	if found == "" {
		return "", errors.New("missing checksum")
	}
	return found, nil
}

func (m *Manager) install(ctx context.Context, version string) (string, error) {
	if len(version) > 120 || !safeVersion.MatchString(version) {
		return "invalid_release", errors.New("invalid version")
	}
	asset := "surn-" + runtime.GOOS + "-" + runtime.GOARCH
	base := "https://github.com/TolgaNogay/surn-releases/releases/download/v" + version + "/"
	var sums strings.Builder
	if err := m.download(ctx, base+"checksums.txt", &sums, 1<<20); err != nil {
		return "download_failed", err
	}
	expected, err := checksum(sums.String(), asset)
	if err != nil {
		return "verification_failed", err
	}
	stage, err := os.CreateTemp(filepath.Dir(m.executable), ".surn-update-*")
	if err != nil {
		return "permission_denied", err
	}
	defer os.Remove(stage.Name())
	hash := sha256.New()
	err = m.download(ctx, base+asset, io.MultiWriter(stage, hash), maxBinary)
	if err == nil {
		err = stage.Sync()
	}
	closeErr := stage.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return "download_failed", err
	}
	if err = m.phase("verifying", ""); err != nil {
		return "state_failed", err
	}
	if hex.EncodeToString(hash.Sum(nil)) != expected {
		return "verification_failed", errors.New("checksum mismatch")
	}
	if err = os.Chmod(stage.Name(), 0755); err != nil {
		return "permission_denied", err
	}
	if err = m.probe(ctx, stage.Name(), version); err != nil {
		return "verification_failed", err
	}
	if err = m.phase("backing_up", ""); err != nil {
		return "state_failed", err
	}
	if m.backup == nil {
		return "backup_failed", errors.New("backup unavailable")
	}
	if err = m.backup(ctx, filepath.Join(m.dir, fmt.Sprintf("before-%s-%d.db", version, time.Now().UnixNano()))); err != nil {
		return "backup_failed", err
	}
	if err = m.phase("installing", ""); err != nil {
		return "state_failed", err
	}
	if err = ctx.Err(); err != nil {
		return "interrupted", err
	}
	previous := m.executable + ".previous"
	if err = atomicCopy(m.executable, previous); err != nil {
		return "permission_denied", err
	}
	if err = os.Rename(stage.Name(), m.executable); err != nil {
		return "install_failed", err
	}
	if err = m.phase("restarting", ""); err != nil {
		_ = atomicCopy(previous, m.executable)
		return "state_failed", err
	}
	if err = m.restart(ctx); err != nil {
		if restoreErr := atomicCopy(previous, m.executable); restoreErr != nil {
			return "restore_failed", restoreErr
		}
		return "restart_failed", err
	}
	return "", nil
}

func atomicCopy(source, dest string) error {
	in, err := os.Open(source)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.CreateTemp(filepath.Dir(dest), ".surn-previous-*")
	if err != nil {
		return err
	}
	defer os.Remove(out.Name())
	_, err = io.Copy(out, in)
	if err == nil {
		err = out.Chmod(0755)
	}
	if err == nil {
		err = out.Sync()
	}
	closeErr := out.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(out.Name(), dest)
}
