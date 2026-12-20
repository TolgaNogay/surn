package auth

import (
	"fmt"
	"testing"
	"time"
)

func TestLimiter(t *testing.T) {
	now := time.Unix(1000, 0)
	l := NewLimiter(3, 15*time.Minute, func() time.Time { return now })
	for range 3 {
		if ok, _ := l.Allowed("a"); !ok {
			t.Fatal("blocked too early")
		}
		l.Fail("a")
		now = now.Add(time.Minute)
	}
	// First failure was 3 minutes ago, so 12 minutes are left.
	if ok, retry := l.Allowed("a"); ok || retry != 12*time.Minute {
		t.Errorf("Allowed = %v, %v, want blocked for 12m", ok, retry)
	}
	if ok, _ := l.Allowed("b"); !ok {
		t.Error("another key is blocked")
	}
	now = now.Add(12 * time.Minute)
	if ok, _ := l.Allowed("a"); !ok {
		t.Error("still blocked after the window")
	}
	for range 3 {
		l.Fail("a")
	}
	l.Reset("a")
	if ok, _ := l.Allowed("a"); !ok {
		t.Error("still blocked after Reset")
	}
}

func TestLimiterForgetsOldKeys(t *testing.T) {
	now := time.Unix(1000, 0)
	l := NewLimiter(3, time.Minute, func() time.Time { return now })
	for i := range 1000 {
		l.Fail(fmt.Sprint(i))
	}
	now = now.Add(2 * time.Minute)
	l.Fail("new")
	if len(l.entries) != 1 {
		t.Errorf("%d keys kept, want 1", len(l.entries))
	}
}
