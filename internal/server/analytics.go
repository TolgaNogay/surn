package server

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"

	"surn/internal/monitor"
)

type analyticsLog struct {
	At       float64 `json:"ts"`
	Duration float64 `json:"duration"`
	Size     int64   `json:"size"`
	Status   int     `json:"status"`
	Request  struct {
		RemoteIP string              `json:"remote_ip"`
		Host     string              `json:"host"`
		Proto    string              `json:"proto"`
		Headers  map[string][]string `json:"headers"`
	} `json:"request"`
	RespHeaders map[string][]string `json:"resp_headers"`
}

type analyticsStat struct {
	Name     string `json:"name"`
	Requests int64  `json:"requests"`
	Bytes    int64  `json:"bytes"`
}

type analyticsPoint struct {
	At       int64 `json:"at"`
	Requests int64 `json:"requests"`
	Errors   int64 `json:"errors"`
}

type analyticsResponse struct {
	From             int64            `json:"from"`
	Until            int64            `json:"until"`
	Requests         int64            `json:"requests"`
	UniqueVisitors   int              `json:"uniqueVisitors"`
	Bandwidth        int64            `json:"bandwidth"`
	ErrorRate        float64          `json:"errorRate"`
	P95Latency       float64          `json:"p95Latency"`
	Series           []analyticsPoint `json:"series"`
	Statuses         []analyticsStat  `json:"statuses"`
	Hosts            []analyticsStat  `json:"hosts"`
	Applications     []analyticsStat  `json:"applications"`
	Locations        []analyticsStat  `json:"locations"`
	Cities           []analyticsStat  `json:"cities"`
	Devices          []analyticsStat  `json:"devices"`
	HTTPVersions     []analyticsStat  `json:"httpVersions"`
	CacheStatuses    []analyticsStat  `json:"cacheStatuses"`
	Referrers        []analyticsStat  `json:"referrers"`
	Browsers         []analyticsStat  `json:"browsers"`
	OperatingSystems []analyticsStat  `json:"operatingSystems"`
	Bots             []analyticsStat  `json:"bots"`
	IPs              []analyticsStat  `json:"ips"`
	Partial          bool             `json:"partial"`
}

func (s *server) analytics(w http.ResponseWriter, r *http.Request) {
	span := queryInt64(r, "span", 86400)
	span = max(900, min(span, 604800))
	now := time.Now().Unix()
	from, until := now-span, now
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	instance, err := s.store.InstanceID(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	entries, err := monitor.Docker(ctx, "surn-"+instance+"-caddy", from*1000, until*1000)
	out := analyticsResponse{From: from, Until: until, Series: make([]analyticsPoint, 24), Partial: err != nil}
	for i := range out.Series {
		out.Series[i].At = from + int64(i+1)*span/24
	}
	if err != nil {
		writeJSON(w, http.StatusOK, out)
		return
	}
	visitors := map[string]struct{}{}
	statuses := map[string]*analyticsStat{}
	hosts := map[string]*analyticsStat{}
	locations := map[string]*analyticsStat{}
	cities := map[string]*analyticsStat{}
	devices := map[string]*analyticsStat{}
	httpVersions := map[string]*analyticsStat{}
	cacheStatuses := map[string]*analyticsStat{}
	referrers := map[string]*analyticsStat{}
	browsers := map[string]*analyticsStat{}
	operatingSystems := map[string]*analyticsStat{}
	bots := map[string]*analyticsStat{}
	ips := map[string]*analyticsStat{}
	latencies := []float64{}
	for _, entry := range entries {
		var row analyticsLog
		if json.Unmarshal([]byte(entry.Text), &row) != nil || row.Status == 0 {
			continue
		}
		out.Requests++
		out.Bandwidth += row.Size
		if row.Status >= 400 {
			out.Series[seriesIndex(entry.At/1000, from, span)].Errors++
		}
		out.Series[seriesIndex(entry.At/1000, from, span)].Requests++
		if row.Request.RemoteIP != "" {
			visitors[row.Request.RemoteIP] = struct{}{}
			addNamedAnalyticsStat(ips, row.Request.RemoteIP, row.Size)
		}
		latencies = append(latencies, row.Duration*1000)
		addAnalyticsStat(statuses, row.Status/100*100, row.Size)
		if row.Request.Host != "" {
			addNamedAnalyticsStat(hosts, row.Request.Host, row.Size)
		}
		if row.Request.Proto != "" {
			addNamedAnalyticsStat(httpVersions, row.Request.Proto, row.Size)
		}
		ua := headerValue(row.Request.Headers, "User-Agent")
		browser, osName, device, bot := classifyUserAgent(ua)
		addNamedAnalyticsStat(browsers, browser, row.Size)
		addNamedAnalyticsStat(operatingSystems, osName, row.Size)
		addNamedAnalyticsStat(devices, device, row.Size)
		if bot != "" {
			addNamedAnalyticsStat(bots, bot, row.Size)
		}
		referrer := headerValue(row.Request.Headers, "Referer")
		if referrer == "" {
			referrer = "Direct"
		}
		addNamedAnalyticsStat(referrers, referrer, row.Size)
		cache := headerValue(row.RespHeaders, "Cache-Status")
		if cache == "" {
			cache = headerValue(row.RespHeaders, "X-Cache")
		}
		if cache != "" {
			addNamedAnalyticsStat(cacheStatuses, cache, row.Size)
		}
	}
	geoIPs := make([]string, 0, min(40, len(visitors)))
	for ip := range visitors {
		if len(geoIPs) == 40 {
			break
		}
		geoIPs = append(geoIPs, ip)
	}
	for _, location := range monitor.DefaultGeoLookup(ctx, geoIPs) {
		if !location.Known {
			continue
		}
		if location.Country != "" {
			addNamedAnalyticsStat(locations, location.Country, 0)
		}
		if location.City != "" {
			addNamedAnalyticsStat(cities, location.City, 0)
		}
	}
	out.UniqueVisitors = len(visitors)
	if out.Requests > 0 {
		out.ErrorRate = float64(sumStats(statuses, 400)) / float64(out.Requests) * 100
	}
	sort.Float64s(latencies)
	if len(latencies) > 0 {
		out.P95Latency = latencies[int(math.Ceil(float64(len(latencies))*0.95))-1]
	}
	out.Statuses = sortedAnalyticsStats(statuses)
	out.Hosts = sortedAnalyticsStats(hosts)
	out.Applications = out.Hosts
	out.Locations = sortedAnalyticsStats(locations)
	out.Cities = sortedAnalyticsStats(cities)
	out.Devices = sortedAnalyticsStats(devices)
	out.HTTPVersions = sortedAnalyticsStats(httpVersions)
	out.CacheStatuses = sortedAnalyticsStats(cacheStatuses)
	out.Referrers = sortedAnalyticsStats(referrers)
	out.Browsers = sortedAnalyticsStats(browsers)
	out.OperatingSystems = sortedAnalyticsStats(operatingSystems)
	out.Bots = sortedAnalyticsStats(bots)
	out.IPs = sortedAnalyticsStats(ips)
	writeJSON(w, http.StatusOK, out)
}

func headerValue(headers map[string][]string, name string) string {
	for key, values := range headers {
		if strings.EqualFold(key, name) && len(values) > 0 {
			return values[0]
		}
	}
	return ""
}

func classifyUserAgent(ua string) (browser, osName, device, bot string) {
	lower := strings.ToLower(ua)
	switch {
	case strings.Contains(lower, "bot"), strings.Contains(lower, "crawler"), strings.Contains(lower, "spider"):
		bot = "Bot"
	case strings.Contains(lower, "curl"), strings.Contains(lower, "wget"), strings.Contains(lower, "python"):
		bot = "HTTP client"
	}
	switch {
	case strings.Contains(lower, "edg/"):
		browser = "Edge"
	case strings.Contains(lower, "chrome/"):
		browser = "Chrome"
	case strings.Contains(lower, "firefox/"):
		browser = "Firefox"
	case strings.Contains(lower, "safari/") && !strings.Contains(lower, "chrome"):
		browser = "Safari"
	case bot != "":
		browser = bot
	default:
		browser = "Unknown"
	}
	switch {
	case strings.Contains(lower, "windows"):
		osName = "Windows"
	case strings.Contains(lower, "android"):
		osName = "Android"
	case strings.Contains(lower, "iphone") || strings.Contains(lower, "ipad"):
		osName = "iOS"
	case strings.Contains(lower, "mac os"):
		osName = "macOS"
	case strings.Contains(lower, "linux"):
		osName = "Linux"
	default:
		osName = "Unknown"
	}
	switch {
	case strings.Contains(lower, "mobile") || strings.Contains(lower, "iphone") || strings.Contains(lower, "android"):
		device = "Mobile"
	case strings.Contains(lower, "ipad") || strings.Contains(lower, "tablet"):
		device = "Tablet"
	default:
		device = "Desktop"
	}
	return
}

func queryInt64(r *http.Request, key string, fallback int64) int64 {
	var value int64
	if _, err := fmt.Sscan(r.URL.Query().Get(key), &value); err != nil || value <= 0 {
		return fallback
	}
	return value
}

func seriesIndex(at, from, span int64) int {
	return min(23, max(0, int((at-from)*24/span)))
}

func addAnalyticsStat(stats map[string]*analyticsStat, status int, bytes int64) {
	addNamedAnalyticsStat(stats, strings.TrimSpace(fmt.Sprint(status))+"", bytes)
}

func addNamedAnalyticsStat(stats map[string]*analyticsStat, name string, bytes int64) {
	stat := stats[name]
	if stat == nil {
		stat = &analyticsStat{Name: name}
		stats[name] = stat
	}
	stat.Requests++
	stat.Bytes += bytes
}

func sumStats(stats map[string]*analyticsStat, from int) int64 {
	var total int64
	for name, stat := range stats {
		var status int
		if _, err := fmt.Sscan(name, &status); err == nil && status >= from {
			total += stat.Requests
		}
	}
	return total
}

func sortedAnalyticsStats(stats map[string]*analyticsStat) []analyticsStat {
	out := make([]analyticsStat, 0, len(stats))
	for _, stat := range stats {
		out = append(out, *stat)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Requests > out[j].Requests })
	if len(out) > 15 {
		out = out[:15]
	}
	return out
}
