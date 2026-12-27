// Package updater manages explicit, persistent panel updates for surn.service.
package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	panelversion "surn/internal/version"
)

var (
	ErrUnsupported  = errors.New("update_unsupported")
	ErrBusy         = errors.New("update_busy")
	ErrSchedule     = errors.New("update_schedule_invalid")
	ErrNotScheduled = errors.New("update_not_scheduled")
	ErrRelease      = errors.New("update_invalid_release")
)

type Job struct {
	Version     string `json:"version"`
	Phase       string `json:"phase"`
	ScheduledAt int64  `json:"scheduledAt"`
	StartedAt   int64  `json:"startedAt"`
	FinishedAt  int64  `json:"finishedAt"`
	Error       string `json:"error,omitempty"`
}

type Status struct {
	Supported      bool   `json:"supported"`
	CurrentVersion string `json:"currentVersion"`
	Job            *Job   `json:"job"`
}

type Manager struct {
	mu                       sync.Mutex
	dir, current, executable string
	supported                bool
	job                      *Job
	client                   *http.Client
	backup                   func(context.Context, string) error
	restart                  func(context.Context) error
	probe                    func(context.Context, string, string) error
}

func New(dataDir, current string, backup func(context.Context, string) error) (*Manager, error) {
	m := &Manager{dir: filepath.Join(dataDir, "updates"), current: current, backup: backup,
		client: &http.Client{Timeout: 5 * time.Minute, CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if req.URL.Scheme != "https" || len(via) >= 10 {
				return errors.New("invalid update redirect")
			}
			return nil
		}},
	}
	m.executable, _ = os.Executable()
	m.executable, _ = filepath.EvalSymlinks(m.executable)
	m.supported = managedService()
	m.restart = func(ctx context.Context) error {
		// Do not wait for systemctl after requesting the restart. The service
		// manager will terminate this process as part of the restart, so waiting
		// here makes a successful restart look like a failure and triggers a
		// rollback of the newly installed binary.
		cmd := exec.Command("systemctl", "--no-block", "restart", "surn.service")
		if err := cmd.Start(); err != nil {
			return err
		}
		return cmd.Process.Release()
	}
	m.probe = func(ctx context.Context, path, expected string) error {
		probeCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		out, err := exec.CommandContext(probeCtx, path, "version").Output()
		if err != nil || strings.TrimSpace(string(out)) != expected {
			return errors.New("binary version mismatch")
		}
		return nil
	}
	if err := os.MkdirAll(m.dir, 0700); err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(filepath.Join(m.dir, "state.json"))
	if errors.Is(err, os.ErrNotExist) {
		return m, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(raw, &m.job); err != nil {
		return nil, err
	}
	if m.job != nil && (m.job.Phase == "queued" || m.job.Phase == "scheduled") && !panelversion.Newer(m.job.Version, current) {
		m.job.Phase = "cancelled"
		m.job.FinishedAt = time.Now().Unix()
		if err := m.save(m.job); err != nil {
			return nil, err
		}
	}
	if m.job != nil && active(m.job.Phase) && m.job.Phase != "queued" && m.job.Phase != "scheduled" {
		if m.job.Phase == "restarting" && m.job.Version == current {
			m.job.Phase = "completed"
		} else {
			m.job.Phase = "failed"
			m.job.Error = "interrupted"
		}
		m.job.FinishedAt = time.Now().Unix()
		if err := m.save(m.job); err != nil {
			return nil, err
		}
	}
	return m, nil
}

func managedService() bool {
	if runtime.GOOS != "linux" || os.Getenv("INVOCATION_ID") == "" {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "systemctl", "show", "surn.service", "--property=MainPID", "--value").Output()
	return err == nil && strings.TrimSpace(string(out)) == strconv.Itoa(os.Getpid())
}

func active(phase string) bool {
	return phase != "completed" && phase != "failed" && phase != "cancelled"
}

func (m *Manager) Status() Status {
	m.mu.Lock()
	defer m.mu.Unlock()
	s := Status{Supported: m.supported, CurrentVersion: m.current}
	if m.job != nil {
		copy := *m.job
		s.Job = &copy
	}
	return s
}

func (m *Manager) Start(version string, at time.Time) (Status, error) {
	m.mu.Lock()
	if !m.supported {
		m.mu.Unlock()
		return Status{}, ErrUnsupported
	}
	if !panelversion.Newer(version, m.current) || len(version) > 120 {
		m.mu.Unlock()
		return Status{}, ErrRelease
	}
	if m.job != nil && active(m.job.Phase) {
		m.mu.Unlock()
		return Status{}, ErrBusy
	}
	now := time.Now()
	phase := "queued"
	if !at.IsZero() {
		if at.Before(now.Add(time.Minute)) || at.After(now.Add(90*24*time.Hour)) {
			m.mu.Unlock()
			return Status{}, ErrSchedule
		}
		phase = "scheduled"
	} else {
		at = now
	}
	job := &Job{Version: version, Phase: phase, ScheduledAt: at.Unix()}
	if err := m.save(job); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	m.job = job
	m.mu.Unlock()
	return m.Status(), nil
}

func (m *Manager) Cancel() (Status, error) {
	m.mu.Lock()
	if m.job == nil || (m.job.Phase != "scheduled" && m.job.Phase != "queued") {
		m.mu.Unlock()
		return Status{}, ErrNotScheduled
	}
	job := *m.job
	job.Phase = "cancelled"
	job.FinishedAt = time.Now().Unix()
	if err := m.save(&job); err != nil {
		m.mu.Unlock()
		return Status{}, err
	}
	m.job = &job
	m.mu.Unlock()
	return m.Status(), nil
}

func (m *Manager) save(job *Job) error {
	raw, err := json.Marshal(job)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(m.dir, ".state-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(raw); err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), filepath.Join(m.dir, "state.json"))
}

func (m *Manager) phase(phase, code string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	job := *m.job
	job.Phase = phase
	job.Error = code
	if phase == "downloading" {
		job.StartedAt = time.Now().Unix()
	}
	if phase == "failed" {
		job.FinishedAt = time.Now().Unix()
	}
	if err := m.save(&job); err != nil {
		return err
	}
	m.job = &job
	return nil
}

func (m *Manager) Run(ctx context.Context) {
	m.runDue(ctx, time.Now())
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			m.runDue(ctx, now)
		}
	}
}

func (m *Manager) runDue(ctx context.Context, now time.Time) {
	m.mu.Lock()
	if !m.supported || m.job == nil || (m.job.Phase != "queued" && m.job.Phase != "scheduled") || m.job.ScheduledAt > now.Unix() {
		m.mu.Unlock()
		return
	}
	job := *m.job
	job.Phase = "downloading"
	job.StartedAt = now.Unix()
	if err := m.save(&job); err != nil {
		m.mu.Unlock()
		return
	}
	m.job = &job
	m.mu.Unlock()
	runCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	if code, err := m.install(runCtx, job.Version); err != nil {
		if saveErr := m.phase("failed", code); saveErr != nil {
			fmt.Fprintf(os.Stderr, "update state: %v\n", saveErr)
		}
	}
}
