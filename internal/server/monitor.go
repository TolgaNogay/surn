package server

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"sync"
	"time"

	"surn/internal/monitor"
	"surn/internal/store"
)

func (s *server) resources(w http.ResponseWriter, r *http.Request) {
	span, _ := strconv.ParseInt(r.URL.Query().Get("span"), 10, 64)
	span = max(900, min(span, 604800))
	history, err := s.store.Samples(r.Context(), time.Now().Unix()-span, max(10, span/240))
	if err != nil {
		internalError(w, r, err)
		return
	}
	current, containers, ready := s.monitor.Latest()
	advanced, err := s.store.AdvancedSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	apps, err := s.store.LiveApps(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	id, err := s.store.InstanceID(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	labels := map[string]string{}
	for _, a := range apps {
		labels[fmt.Sprintf("surn-%s-%d", id, a.ID)] = a.Project + " / " + a.Environment + " / " + a.App
	}
	writeJSON(w, 200, map[string]any{"current": current, "history": history, "docker": ready, "containers": containers, "labels": labels, "thresholds": map[string]int{"warning": advanced.MonitorWarningPercent, "critical": advanced.MonitorCriticalPercent}})
}

func (s *server) monitorTraffic(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	general, _ := s.store.GeneralSettings(ctx)
	snap := monitor.LiveTraffic(ctx, general.PublicIPv4, nil)
	writeJSON(w, 200, snap)
}

func (s *server) monitorLogs(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Second)
	defer cancel()
	q := r.URL.Query()
	from, _ := strconv.ParseInt(q.Get("from"), 10, 64)
	from = max(from, time.Now().Add(-7*24*time.Hour).UnixMilli())
	until, _ := strconv.ParseInt(q.Get("until"), 10, 64)
	if until <= 0 || until > time.Now().UnixMilli() {
		until = time.Now().UnixMilli()
	}
	selected, _ := strconv.ParseInt(q.Get("app"), 10, 64)
	source := q.Get("source")
	if !validMonitorLogSource(source) {
		http.Error(w, "invalid source", 400)
		return
	}
	data, err := s.monitorLogData(ctx, source, from, until, selected, q.Get("project"))
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, 200, data)
}

func validMonitorLogSource(source string) bool {
	switch source {
	case "system", "server", "proxy", "app", "build":
		return true
	default:
		return false
	}
}

func (s *server) monitorLogData(ctx context.Context, source string, from, until, selected int64, project string) (map[string]any, error) {
	instance, err := s.store.InstanceID(ctx)
	if err != nil {
		return nil, err
	}
	rows := []monitor.Entry{}
	apps := []store.RecentDeployment{}
	partial := false
	truncated := false
	switch source {
	case "system":
		rows = monitor.System.Since(from)
	case "server", "proxy":
		name := ""
		if source == "proxy" {
			name = "surn-" + instance + "-caddy"
		}
		entries, err := monitor.Docker(ctx, name, from, until)
		partial = err != nil
		for _, e := range entries {
			e.Source = source
			rows = append(rows, e)
		}
	case "app", "build":
		if source == "build" {
			apps, err = s.store.RecentDeployments(ctx, 100)
		} else {
			apps, err = s.store.LiveApps(ctx)
		}
		if err != nil {
			return nil, err
		}
		var mu sync.Mutex
		var wg sync.WaitGroup
		slots := make(chan struct{}, 4)
		count := 0
		for _, a := range apps {
			if selected != 0 && a.AppID != selected || project != "" && a.Project != project {
				continue
			}
			if source == "build" && (a.CreatedAt*1000 < from || a.CreatedAt*1000 > until) {
				continue
			}
			if count >= 24 {
				mu.Lock()
				partial = true
				truncated = true
				mu.Unlock()
				break
			}
			count++
			slots <- struct{}{}
			wg.Go(func() {
				defer func() { <-slots }()
				var entries []monitor.Entry
				var err error
				label := a.Project + "/" + a.Environment + "/" + a.App
				if source == "build" {
					entries, err = monitor.Build(s.dataDir, a.ID, a.CreatedAt*1000)
					label += fmt.Sprintf(" #%d", a.ID)
				} else {
					entries, err = monitor.Docker(ctx, fmt.Sprintf("surn-%s-%d", instance, a.ID), from, until)
				}
				mask := s.deploys.Masker(ctx, a.AppID)
				mu.Lock()
				defer mu.Unlock()
				if err != nil {
					partial = true
				}
				for _, e := range entries {
					e.Source = label
					e.AppID = a.AppID
					e.Text = mask(e.Text)
					rows = append(rows, e)
				}
			})
		}
		wg.Wait()
	}
	rows = slices.DeleteFunc(rows, func(e monitor.Entry) bool { return e.At > until })
	slices.SortStableFunc(rows, func(a, b monitor.Entry) int {
		if a.At == b.At {
			return cmp.Compare(a.Source, b.Source)
		}
		return cmp.Compare(a.At, b.At)
	})
	if len(rows) > 1500 {
		rows = rows[len(rows)-1500:]
		truncated = true
	}
	first, last := int64(0), int64(0)
	if len(rows) > 0 {
		first, last = rows[0].At, rows[len(rows)-1].At
	}
	return map[string]any{"rows": rows, "apps": apps, "partial": partial, "truncated": truncated, "first_timestamp": first, "last_timestamp": last}, nil
}
