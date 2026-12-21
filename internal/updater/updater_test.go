package updater

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func testManager(t *testing.T) (*Manager, string) {
	t.Helper()
	dir := t.TempDir()
	m, err := New(dir, "0.2.1", func(ctx context.Context, path string) error {
		return os.WriteFile(path, []byte("database snapshot"), 0600)
	})
	if err != nil {
		t.Fatal(err)
	}
	m.supported = true
	m.executable = filepath.Join(dir, "surn")
	if err := os.WriteFile(m.executable, []byte("old binary"), 0755); err != nil {
		t.Fatal(err)
	}
	m.probe = func(context.Context, string, string) error { return nil }
	m.restart = func(context.Context) error { return nil }
	return m, dir
}

func downloads(m *Manager, binary []byte, badChecksum bool) {
	sum := fmt.Sprintf("%x", sha256.Sum256(binary))
	if badChecksum {
		sum = strings.Repeat("0", 64)
	}
	m.client = &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "github.com" || !strings.HasPrefix(r.URL.Path, "/TolgaNogay/surn-releases/releases/download/v0.3.0/") {
			return nil, errors.New("unexpected URL")
		}
		body := string(binary)
		if strings.HasSuffix(r.URL.Path, "/checksums.txt") {
			body = sum + "  surn-" + runtime.GOOS + "-" + runtime.GOARCH + "\n"
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Header: make(http.Header)}, nil
	})}
}

func TestInstallAndRecovery(t *testing.T) {
	m, dir := testManager(t)
	downloads(m, []byte("new binary"), false)
	if _, err := m.Start("0.3.0", time.Time{}); err != nil {
		t.Fatal(err)
	}
	m.runDue(context.Background(), time.Now())
	if got := m.Status().Job.Phase; got != "restarting" {
		t.Fatalf("phase: %s", got)
	}
	for path, want := range map[string]string{m.executable: "new binary", m.executable + ".previous": "old binary"} {
		raw, err := os.ReadFile(path)
		if err != nil || string(raw) != want {
			t.Fatalf("%s: %q %v", path, raw, err)
		}
	}
	backups, _ := filepath.Glob(filepath.Join(m.dir, "before-*.db"))
	if len(backups) != 1 {
		t.Fatalf("backups: %v", backups)
	}
	restarted, err := New(dir, "0.3.0", nil)
	if err != nil {
		t.Fatal(err)
	}
	if restarted.Status().Job.Phase != "completed" {
		t.Fatalf("not completed: %+v", restarted.Status())
	}
}

func TestInstallFailuresPreserveBinary(t *testing.T) {
	for _, tc := range []struct {
		name, code string
		setup      func(*Manager)
	}{
		{"download", "download_failed", func(m *Manager) {
			m.client = &http.Client{Transport: transport(func(*http.Request) (*http.Response, error) { return nil, errors.New("offline") })}
		}},
		{"checksum", "verification_failed", func(m *Manager) { downloads(m, []byte("new binary"), true) }},
		{"probe", "verification_failed", func(m *Manager) {
			m.probe = func(context.Context, string, string) error { return errors.New("wrong version") }
		}},
		{"backup", "backup_failed", func(m *Manager) { m.backup = func(context.Context, string) error { return errors.New("disk full") } }},
		{"restart", "restart_failed", func(m *Manager) { m.restart = func(context.Context) error { return errors.New("restart rejected") } }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			m, _ := testManager(t)
			downloads(m, []byte("new binary"), false)
			tc.setup(m)
			if _, err := m.Start("0.3.0", time.Time{}); err != nil {
				t.Fatal(err)
			}
			m.runDue(context.Background(), time.Now())
			job := m.Status().Job
			if job.Phase != "failed" || job.Error != tc.code {
				t.Fatalf("job: %+v", job)
			}
			raw, err := os.ReadFile(m.executable)
			if err != nil || string(raw) != "old binary" {
				t.Fatalf("current binary: %q %v", raw, err)
			}
		})
	}
}

func TestSchedulingPersistsAndCancels(t *testing.T) {
	m, dir := testManager(t)
	when := time.Now().Add(time.Hour)
	if _, err := m.Start("0.3.0", when); err != nil {
		t.Fatal(err)
	}
	reloaded, err := New(dir, "0.2.1", nil)
	if err != nil {
		t.Fatal(err)
	}
	reloaded.supported = true
	if got := reloaded.Status().Job; got.Phase != "scheduled" || got.ScheduledAt != when.Unix() {
		t.Fatalf("schedule: %+v", got)
	}
	reloaded.runDue(context.Background(), time.Now())
	if reloaded.Status().Job.Phase != "scheduled" {
		t.Fatal("ran early")
	}
	if _, err := reloaded.Start("0.4.0", time.Time{}); !errors.Is(err, ErrBusy) {
		t.Fatalf("duplicate: %v", err)
	}
	if _, err := reloaded.Cancel(); err != nil {
		t.Fatal(err)
	}
	reloaded.runDue(context.Background(), when.Add(time.Hour))
	if reloaded.Status().Job.Phase != "cancelled" {
		t.Fatal("cancelled job ran")
	}
	if _, err := reloaded.Cancel(); !errors.Is(err, ErrNotScheduled) {
		t.Fatalf("cancel twice: %v", err)
	}
}

func TestUpdateGuards(t *testing.T) {
	m, _ := testManager(t)
	for _, version := range []string{"0.2.1", "0.1.0", "../../bad"} {
		if _, err := m.Start(version, time.Time{}); !errors.Is(err, ErrRelease) {
			t.Fatalf("accepted %q: %v", version, err)
		}
	}
	for _, when := range []time.Time{time.Now().Add(-time.Hour), time.Now().Add(30 * time.Second), time.Now().Add(91 * 24 * time.Hour)} {
		if _, err := m.Start("0.3.0", when); !errors.Is(err, ErrSchedule) {
			t.Fatalf("accepted time: %v", err)
		}
	}
	m.supported = false
	if _, err := m.Start("0.3.0", time.Time{}); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("unsupported: %v", err)
	}
}

func TestConcurrentStartOnlyQueuesOnce(t *testing.T) {
	m, _ := testManager(t)
	var wg sync.WaitGroup
	results := make(chan error, 20)
	for range 20 {
		wg.Go(func() { _, err := m.Start("0.3.0", time.Time{}); results <- err })
	}
	wg.Wait()
	close(results)
	wins := 0
	for err := range results {
		if err == nil {
			wins++
		} else if !errors.Is(err, ErrBusy) {
			t.Fatal(err)
		}
	}
	if wins != 1 {
		t.Fatalf("queued %d times", wins)
	}
}

func TestPendingDowngradeIsCancelledAfterManualUpgrade(t *testing.T) {
	m, dir := testManager(t)
	if _, err := m.Start("0.3.0", time.Now().Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	newer, err := New(dir, "0.4.0", nil)
	if err != nil {
		t.Fatal(err)
	}
	if newer.Status().Job.Phase != "cancelled" {
		t.Fatal("pending downgrade survived")
	}
}
