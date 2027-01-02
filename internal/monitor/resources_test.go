package monitor

import (
	"testing"

	"surn/internal/store"
)

func TestSample(t *testing.T) {
	s, prev := measure(t.Context(), t.TempDir(), counters{})
	if s.CPU < 0 || s.Capacity == 0 || s.Total == 0 || s.Rx != -1 {
		t.Fatalf("%+v", s)
	}
	next, _ := measure(t.Context(), t.TempDir(), prev)
	if next.Rx < 0 || next.Tx < 0 {
		t.Fatalf("network unavailable: %+v", next)
	}
}

func TestUpdateThresholdAlertsUsesConfiguredCriticalValue(t *testing.T) {
	high := map[string]bool{}
	thresholds := store.DefaultAdvancedSettings()
	thresholds.MonitorWarningPercent = 60
	thresholds.MonitorCriticalPercent = 70
	var events []string
	notify := func(event string) { events = append(events, event) }

	updateThresholdAlerts(high, thresholds, map[string]float64{"cpu": 65, "ram": 70}, notify)
	if len(events) != 1 || events[0] != "ram" {
		t.Fatalf("events at warning level = %v, want only ram at critical level", events)
	}

	updateThresholdAlerts(high, thresholds, map[string]float64{"ram": 75}, notify)
	if len(events) != 1 {
		t.Fatalf("repeated critical sample re-notified: %v", events)
	}

	updateThresholdAlerts(high, thresholds, map[string]float64{"ram": 50}, notify)
	updateThresholdAlerts(high, thresholds, map[string]float64{"ram": 70}, notify)
	if len(events) != 2 {
		t.Fatalf("recovery did not re-arm alert: %v", events)
	}
}
