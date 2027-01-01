// Package monitor samples the machine running Surn. Docker may run inside a VM.
package monitor

import (
	"context"
	"encoding/json"
	"log"
	"os/exec"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/disk"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/shirou/gopsutil/v4/net"
	"surn/internal/store"
)

type Snapshot struct {
	store.Sample
	Memory, Capacity, Used, Total, Uptime uint64
}
type Container struct {
	Name, CPUPerc, MemUsage, NetIO, BlockIO string
}
type Monitor struct {
	mu         sync.RWMutex
	current    Snapshot
	containers []Container
	docker     bool
}

func (m *Monitor) Latest() (Snapshot, []Container, bool) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.current, m.containers, m.docker
}

func updateThresholdAlerts(high map[string]bool, thresholds store.AdvancedSettings, values map[string]float64, notify func(string)) {
	for key, value := range values {
		if value >= float64(thresholds.MonitorCriticalPercent) && !high[key] {
			high[key] = true
			notify(key)
		}
		if value >= 0 && value < float64(thresholds.MonitorWarningPercent) {
			high[key] = false
		}
	}
}

type counters struct {
	at                  time.Time
	rx, tx, read, write uint64
	network, storage    bool
}

func measure(ctx context.Context, dir string, prev counters) (Snapshot, counters) {
	var s Snapshot
	c := counters{at: time.Now()}
	s.Sample = store.Sample{At: c.at.Unix(), CPU: -1, RAM: -1, Disk: -1, Rx: -1, Tx: -1, Read: -1, Write: -1}
	s.Uptime, _ = host.UptimeWithContext(ctx)
	if v, err := mem.VirtualMemoryWithContext(ctx); err == nil {
		s.Memory = v.Used
		s.Capacity = v.Total
		s.RAM = v.UsedPercent
	}
	if v, err := disk.UsageWithContext(ctx, dir); err == nil {
		s.Used = v.Used
		s.Total = v.Total
		s.Disk = v.UsedPercent
	}
	if v, err := net.IOCountersWithContext(ctx, false); err == nil && len(v) > 0 {
		c.network = true
		c.rx = v[0].BytesRecv
		c.tx = v[0].BytesSent
	}
	if v, err := disk.IOCountersWithContext(ctx); err == nil && len(v) > 0 {
		for _, d := range v {
			c.read += d.ReadBytes
			c.write += d.WriteBytes
		}
		c.storage = true
	}
	seconds := c.at.Sub(prev.at).Seconds()
	rate := func(now, last uint64) float64 {
		if now < last || seconds <= 0 {
			return -1
		}
		return float64(now-last) / seconds
	}
	if c.network && prev.network {
		s.Rx = rate(c.rx, prev.rx)
		s.Tx = rate(c.tx, prev.tx)
	}
	if c.storage && prev.storage {
		s.Read = rate(c.read, prev.read)
		s.Write = rate(c.write, prev.write)
	}
	interval := time.Duration(0)
	if prev.at.IsZero() {
		interval = 250 * time.Millisecond
	}
	if v, err := cpu.PercentWithContext(ctx, interval, false); err == nil && len(v) > 0 {
		s.CPU = v[0]
	}
	return s, c
}

func (m *Monitor) Run(ctx context.Context, st *store.Store, dir string) {
	System.Write([]byte("Surn monitoring started"))
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	var prev counters
	var dockerReady bool
	first := true
	high := map[string]bool{}
	for {
		s, next := measure(ctx, dir, prev)
		prev = next
		if ctx.Err() != nil {
			return
		}
		thresholds := store.DefaultAdvancedSettings()
		if saved, err := st.AdvancedSettings(ctx); err == nil {
			thresholds = saved
		}
		updateThresholdAlerts(high, thresholds, map[string]float64{"cpu": s.CPU, "ram": s.RAM, "disk": s.Disk}, func(event string) {
			st.Notify(ctx, event, "localhost")
		})
		if err := st.SaveSample(ctx, s.Sample); err != nil && ctx.Err() == nil {
			log.Printf("monitor: %v", err)
		}
		m.mu.Lock()
		m.current = s
		m.mu.Unlock()
		child, cancel := context.WithTimeout(ctx, 7*time.Second)
		out, err := exec.CommandContext(child, "docker", "stats", "--no-stream", "--format", "{{json .}}").Output()
		cancel()
		rows := []Container{}
		for line := range strings.Lines(string(out)) {
			var row Container
			if json.Unmarshal([]byte(line), &row) == nil && row.Name != "" {
				rows = append(rows, row)
			}
		}
		if first || dockerReady != (err == nil) {
			if !first && err != nil {
				st.Notify(ctx, "docker", "localhost")
			}
			first = false
			dockerReady = err == nil
			if dockerReady {
				System.Write([]byte("Docker stats connected"))
			} else {
				System.Write([]byte("WARN Docker stats unavailable"))
			}
		}
		m.mu.Lock()
		m.containers = rows
		m.docker = err == nil
		m.mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
