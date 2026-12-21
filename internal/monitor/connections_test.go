package monitor

import (
	"context"
	"testing"
)

func TestLiveTrafficSmoke(t *testing.T) {
	t.Parallel()
	called := false
	snap := LiveTraffic(context.Background(), "1.1.1.1", func(_ context.Context, ips []string) map[string]GeoLocation {
		called = true
		out := map[string]GeoLocation{}
		for _, ip := range ips {
			out[ip] = GeoLocation{IP: ip, Country: "Testland", CountryCode: "TL", City: "TestCity", Lat: 41.0, Lon: 29.0, Known: true}
		}
		return out
	})
	if !called && len(snap.Peers) > 0 {
		t.Log("all peers served from cache")
	}
	if snap.Timestamp <= 0 {
		t.Fatalf("invalid timestamp %d", snap.Timestamp)
	}
}
