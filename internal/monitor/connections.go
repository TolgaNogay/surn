package monitor

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/netip"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/shirou/gopsutil/v4/net"
)

// GeoLocation represents coarse IP geolocation for a host or peer.
type GeoLocation struct {
	IP          string  `json:"ip"`
	Country     string  `json:"country"`
	CountryCode string  `json:"countryCode"`
	City        string  `json:"city"`
	ISP         string  `json:"isp"`
	Lat         float64 `json:"lat"`
	Lon         float64 `json:"lon"`
	Known       bool    `json:"known"`
}

// TrafficPeer summarizes live socket connections to/from a remote IP.
type TrafficPeer struct {
	IP          string  `json:"ip"`
	Scope       string  `json:"scope"`     // public or local
	Direction   string  `json:"direction"` // inbound, outbound, or both
	Connections int     `json:"connections"`
	Ports       []int   `json:"ports"`
	Country     string  `json:"country,omitempty"`
	CountryCode string  `json:"countryCode,omitempty"`
	City        string  `json:"city,omitempty"`
	ISP         string  `json:"isp,omitempty"`
	Lat         float64 `json:"lat,omitempty"`
	Lon         float64 `json:"lon,omitempty"`
	GeoKnown    bool    `json:"geoKnown"`
}

// TrafficSnapshot is returned by GET /api/monitoring/traffic.
type TrafficSnapshot struct {
	Timestamp     int64         `json:"timestamp"`
	Origin        GeoLocation   `json:"origin"`
	Peers         []TrafficPeer `json:"peers"`
	InboundCount  int           `json:"inboundCount"`
	OutboundCount int           `json:"outboundCount"`
	LocalCount    int           `json:"localCount"`
}

type geoCacheEntry struct {
	loc       GeoLocation
	expiresAt time.Time
}

var (
	geoMu    sync.RWMutex
	geoCache = map[string]geoCacheEntry{}
)

// GeoResolver allows substituting the batch IP lookup in tests.
type GeoResolver func(ctx context.Context, ips []string) map[string]GeoLocation

// LiveTraffic inspects active host INET sockets and enriches public IPs with cached geolocation.
func LiveTraffic(ctx context.Context, serverIP string, resolve GeoResolver) TrafficSnapshot {
	snap := TrafficSnapshot{
		Timestamp: time.Now().Unix(),
		Origin:    GeoLocation{IP: serverIP},
		Peers:     []TrafficPeer{},
	}

	conns, err := net.ConnectionsWithContext(ctx, "inet")
	if err != nil {
		return snap
	}

	listenPorts := map[uint32]bool{}
	for _, c := range conns {
		if c.Status == "LISTEN" && c.Laddr.Port > 0 {
			listenPorts[c.Laddr.Port] = true
		}
	}

	type agg struct {
		ip       string
		scope    string
		inbound  bool
		outbound bool
		count    int
		ports    map[int]bool
	}
	byIP := map[string]*agg{}

	for _, c := range conns {
		if c.Status == "LISTEN" || c.Raddr.IP == "" {
			continue
		}
		addr, parseErr := netip.ParseAddr(strings.TrimSpace(c.Raddr.IP))
		if parseErr != nil {
			continue
		}
		addr = addr.Unmap()
		if addr.IsLoopback() || addr.IsUnspecified() || addr.IsMulticast() || addr.IsLinkLocalUnicast() {
			continue
		}

		ipStr := addr.String()
		scope := "public"
		if addr.IsPrivate() {
			scope = "local"
		}

		entry, ok := byIP[ipStr]
		if !ok {
			entry = &agg{ip: ipStr, scope: scope, ports: map[int]bool{}}
			byIP[ipStr] = entry
		}
		entry.count++

		isInbound := listenPorts[c.Laddr.Port] || (c.Laddr.Port > 0 && c.Laddr.Port < 10000 && c.Raddr.Port >= 10000)
		if isInbound {
			entry.inbound = true
			if c.Laddr.Port > 0 {
				entry.ports[int(c.Laddr.Port)] = true
			}
			snap.InboundCount++
		} else {
			entry.outbound = true
			if c.Raddr.Port > 0 {
				entry.ports[int(c.Raddr.Port)] = true
			}
			snap.OutboundCount++
		}
		if scope == "local" {
			snap.LocalCount++
		}
	}

	peers := make([]TrafficPeer, 0, len(byIP))
	var toLookup []string
	if serverIP != "" {
		if parsed, pErr := netip.ParseAddr(serverIP); pErr == nil && !parsed.IsLoopback() && !parsed.IsPrivate() && !parsed.IsUnspecified() {
			toLookup = append(toLookup, serverIP)
		}
	}

	for _, item := range byIP {
		dir := "outbound"
		if item.inbound && item.outbound {
			dir = "both"
		} else if item.inbound {
			dir = "inbound"
		}
		ports := make([]int, 0, len(item.ports))
		for p := range item.ports {
			ports = append(ports, p)
		}
		slices.Sort(ports)
		if len(ports) > 4 {
			ports = ports[:4]
		}
		peers = append(peers, TrafficPeer{
			IP:          item.ip,
			Scope:       item.scope,
			Direction:   dir,
			Connections: item.count,
			Ports:       ports,
		})
		if item.scope == "public" {
			toLookup = append(toLookup, item.ip)
		}
	}

	sort.Slice(peers, func(i, j int) bool {
		if peers[i].Scope != peers[j].Scope {
			return peers[i].Scope == "public"
		}
		if peers[i].Connections != peers[j].Connections {
			return peers[i].Connections > peers[j].Connections
		}
		return peers[i].IP < peers[j].IP
	})
	if len(peers) > 60 {
		peers = peers[:60]
	}

	if resolve == nil {
		resolve = DefaultGeoLookup
	}
	geo := lookupCached(ctx, toLookup, resolve)
	if serverIP != "" {
		if loc, ok := geo[serverIP]; ok && loc.Known {
			snap.Origin = loc
		}
	}
	for i := range peers {
		if loc, ok := geo[peers[i].IP]; ok && loc.Known {
			peers[i].Country = loc.Country
			peers[i].CountryCode = loc.CountryCode
			peers[i].City = loc.City
			peers[i].ISP = loc.ISP
			peers[i].Lat = loc.Lat
			peers[i].Lon = loc.Lon
			peers[i].GeoKnown = true
		}
	}
	snap.Peers = peers
	return snap
}

func lookupCached(ctx context.Context, ips []string, resolve GeoResolver) map[string]GeoLocation {
	out := map[string]GeoLocation{}
	var missing []string
	now := time.Now()

	geoMu.RLock()
	for _, ip := range ips {
		if ip == "" {
			continue
		}
		if entry, ok := geoCache[ip]; ok && now.Before(entry.expiresAt) {
			out[ip] = entry.loc
		} else if !slices.Contains(missing, ip) {
			missing = append(missing, ip)
		}
	}
	geoMu.RUnlock()

	if len(missing) == 0 {
		return out
	}
	if len(missing) > 40 {
		missing = missing[:40]
	}

	resolved := resolve(ctx, missing)
	geoMu.Lock()
	for _, ip := range missing {
		loc, ok := resolved[ip]
		ttl := 12 * time.Hour
		if !ok || !loc.Known {
			loc = GeoLocation{IP: ip}
			ttl = 5 * time.Minute
		}
		geoCache[ip] = geoCacheEntry{loc: loc, expiresAt: now.Add(ttl)}
		out[ip] = loc
	}
	geoMu.Unlock()
	return out
}

var geoHTTPClient = &http.Client{Timeout: 2500 * time.Millisecond}

// DefaultGeoLookup queries ip-api.com batch endpoint for coarse country/city/lat/lon coordinates.
func DefaultGeoLookup(ctx context.Context, ips []string) map[string]GeoLocation {
	out := make(map[string]GeoLocation, len(ips))
	if len(ips) == 0 {
		return out
	}
	type batchReq struct {
		Query  string `json:"query"`
		Fields string `json:"fields"`
	}
	reqItems := make([]batchReq, len(ips))
	for i, ip := range ips {
		reqItems[i] = batchReq{Query: ip, Fields: "status,query,country,countryCode,city,isp,org,lat,lon"}
	}
	payload, err := json.Marshal(reqItems)
	if err != nil {
		return out
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "http://ip-api.com/batch", bytes.NewReader(payload))
	if err != nil {
		return out
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := geoHTTPClient.Do(req)
	if err != nil {
		return out
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return out
	}
	var rows []struct {
		Status      string  `json:"status"`
		Query       string  `json:"query"`
		Country     string  `json:"country"`
		CountryCode string  `json:"countryCode"`
		City        string  `json:"city"`
		ISP         string  `json:"isp"`
		Org         string  `json:"org"`
		Lat         float64 `json:"lat"`
		Lon         float64 `json:"lon"`
	}
	if err := json.NewDecoder(res.Body).Decode(&rows); err != nil {
		return out
	}
	for _, r := range rows {
		if r.Status != "success" || r.Query == "" {
			continue
		}
		org := strings.TrimSpace(r.Org)
		if org == "" {
			org = strings.TrimSpace(r.ISP)
		}
		out[r.Query] = GeoLocation{
			IP:          r.Query,
			Country:     r.Country,
			CountryCode: r.CountryCode,
			City:        r.City,
			ISP:         org,
			Lat:         r.Lat,
			Lon:         r.Lon,
			Known:       true,
		}
	}
	return out
}

// FormatPorts joins ports for compact logging/display.
func FormatPorts(ports []int) string {
	parts := make([]string, len(ports))
	for i, p := range ports {
		parts[i] = strconv.Itoa(p)
	}
	return strings.Join(parts, ", ")
}
