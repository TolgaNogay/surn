package monitor

import "testing"

func TestSample(t *testing.T) {
	s, prev := measure(t.Context(), t.TempDir(), counters{})
	if s.CPU < 0 || s.Capacity == 0 || s.Total == 0 || s.Uptime == 0 || s.Rx != -1 {
		t.Fatalf("%+v", s)
	}
	next, _ := measure(t.Context(), t.TempDir(), prev)
	if next.Rx < 0 || next.Tx < 0 {
		t.Fatalf("network unavailable: %+v", next)
	}
}
