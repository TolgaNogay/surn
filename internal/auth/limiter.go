package auth

import (
	"sync"
	"time"
)

// Limiter blocks a key after max failures, until window has passed since the first of them.
type Limiter struct {
	max    int
	window time.Duration
	now    func() time.Time

	mu        sync.Mutex
	entries   map[string]entry
	lastSweep time.Time
}

type entry struct {
	failures int
	first    time.Time
}

func NewLimiter(max int, window time.Duration, now func() time.Time) *Limiter {
	return &Limiter{max: max, window: window, now: now, entries: map[string]entry{}, lastSweep: now()}
}

func (l *Limiter) Allowed(key string) (ok bool, retryAfter time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	e := l.entries[key]
	left := e.first.Add(l.window).Sub(l.now())
	if e.failures < l.max || left <= 0 {
		return true, 0
	}
	return false, left
}

func (l *Limiter) Fail(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if now.Sub(l.lastSweep) >= l.window {
		for k, e := range l.entries {
			if now.Sub(e.first) >= l.window {
				delete(l.entries, k)
			}
		}
		l.lastSweep = now
	}
	e := l.entries[key]
	if now.Sub(e.first) >= l.window {
		e = entry{first: now}
	}
	e.failures++
	l.entries[key] = e
}

func (l *Limiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.entries, key)
}
