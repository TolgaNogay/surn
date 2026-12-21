package server

import (
	"context"
	"net"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
	"time"
	"unicode"
)

func (s *server) setDomains(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Domains *[]store.Domain `json:"domains"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if in.Domains == nil || len(*in.Domains) > 64 {
		fieldError(w, "domain", problem.DomainInvalid)
		return
	}
	list := *in.Domains
	seen := map[string]bool{}
	for i := range list {
		d := &list[i]
		d.Host = strings.ToLower(strings.TrimSpace(d.Host))
		if !project.ValidDomain(d.Host) {
			fieldError(w, "domain", problem.DomainInvalid)
			return
		}
		if seen[d.Host] {
			fieldError(w, "domain", problem.DomainTaken)
			return
		}
		seen[d.Host] = true
		if d.Port < 0 || d.Port > 65535 {
			fieldError(w, "port", problem.PortInvalid)
			return
		}
		if d.Path != "" && (!strings.ContainsAny(d.Path[:1], "/?#") || len(d.Path) > 2048 || strings.ContainsFunc(d.Path, func(r rune) bool {
			return r < 0x20 || r == 0x7f || r == '\\' || unicode.IsSpace(r)
		})) {
			fieldError(w, "path", problem.LinkInvalid)
			return
		}
		if i == 0 {
			d.Redirect = false
		}
		if strings.HasSuffix(d.Host, ".localhost") {
			d.HTTP = true
		}
	}
	ctx, cancel := finishing(r)
	defer cancel()
	id := pathID(r)
	a, err := s.store.App(ctx, id)
	if err == nil {
		err = s.store.SetDomains(ctx, id, list)
	}
	if err == nil && a.Live != 0 {
		err = s.deploys.Sync(ctx)
	}
	s.done(w, r, err)
}

func (s *server) dns(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	list, err := s.store.Domains(ctx, pathID(r))
	result := map[string][]string{}
	for _, d := range list {
		if strings.HasSuffix(d.Host, ".localhost") {
			result[d.Host] = []string{"127.0.0.1"}
			continue
		}
		ips, _ := net.DefaultResolver.LookupHost(ctx, d.Host)
		result[d.Host] = ips
	}
	s.reply(w, r, http.StatusOK, result, err)
}

type dnsCheckRecord struct {
	Type     string   `json:"type"`
	Host     string   `json:"host"`
	Target   string   `json:"target"`
	Resolved []string `json:"resolved"`
	Status   string   `json:"status"`
}

func isWildcardDevDomain(host string) bool {
	return strings.HasSuffix(host, ".localhost") ||
		strings.HasSuffix(host, ".sslip.io") ||
		strings.HasSuffix(host, ".nip.io") ||
		strings.HasSuffix(host, ".traefik.me")
}

func isLocalOrDevIP(ip, serverIP string) bool {
	if ip == "" {
		return false
	}
	if ip == serverIP || ip == "127.0.0.1" || ip == "::1" {
		return true
	}
	local4, local6 := fallbackInterfaceIPs()
	return (local4 != "" && ip == local4) || (local6 != "" && ip == local6)
}

func (s *server) checkDomainDNS(w http.ResponseWriter, r *http.Request) {
	rawHost := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("host")))
	if !project.ValidDomain(rawHost) {
		fieldError(w, "domain", problem.DomainInvalid)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	if _, err := s.store.App(ctx, pathID(r)); err != nil {
		s.done(w, r, err)
		return
	}

	serverIP := ""
	if strings.HasSuffix(rawHost, ".localhost") {
		serverIP = "127.0.0.1"
	} else {
		if gen, err := s.store.GeneralSettings(ctx); err == nil && gen.PublicIPv4 != "" {
			serverIP = gen.PublicIPv4
		}
		if serverIP == "" {
			detect := s.ipDetector
			if detect == nil {
				detect = defaultDetectPublicIPs
			}
			ipv4, _ := detect(ctx)
			serverIP = ipv4
		}
	}

	lookup := s.dnsLookup
	if lookup == nil {
		lookup = net.DefaultResolver.LookupHost
	}

	apex := strings.TrimPrefix(rawHost, "www.")
	hosts := []string{apex, "www." + apex}
	records := make([]dnsCheckRecord, 0, len(hosts))
	for _, h := range hosts {
		var resolved []string
		target := serverIP
		status := "unverified"
		if strings.HasSuffix(h, ".localhost") {
			target = "127.0.0.1"
			resolved = []string{"127.0.0.1"}
			status = "verified"
		} else {
			ips, _ := lookup(ctx, h)
			for _, ip := range ips {
				if ip != "" && !slices.Contains(resolved, ip) {
					resolved = append(resolved, ip)
				}
			}
			if isWildcardDevDomain(h) {
				if len(resolved) > 0 {
					matchedIP := ""
					for _, ip := range resolved {
						if isLocalOrDevIP(ip, serverIP) {
							matchedIP = ip
							break
						}
					}
					if matchedIP != "" {
						target = matchedIP
						status = "verified"
					} else {
						status = "rejected"
					}
				}
			} else if serverIP != "" {
				switch {
				case slices.Contains(resolved, serverIP):
					status = "verified"
				case slices.ContainsFunc(resolved, isCloudflareProxyIP):
					status = "proxied"
				case len(resolved) > 0:
					status = "rejected"
				default:
					status = "unverified"
				}
			} else if slices.ContainsFunc(resolved, isCloudflareProxyIP) {
				status = "proxied"
			} else if len(resolved) > 0 {
				status = "rejected"
			}
		}
		if resolved == nil {
			resolved = []string{}
		}
		records = append(records, dnsCheckRecord{
			Type:     "A",
			Host:     h,
			Target:   target,
			Resolved: resolved,
			Status:   status,
		})
	}

	s.reply(w, r, http.StatusOK, map[string]any{
		"host":     rawHost,
		"serverIp": serverIP,
		"records":  records,
	}, nil)
}

var cloudflareIPv4Prefixes = func() []netip.Prefix {
	cidrs := []string{
		"173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
		"141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
		"197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
		"104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
	}
	out := make([]netip.Prefix, 0, len(cidrs))
	for _, c := range cidrs {
		if p, err := netip.ParsePrefix(c); err == nil {
			out = append(out, p)
		}
	}
	return out
}()

func isCloudflareProxyIP(raw string) bool {
	addr, err := netip.ParseAddr(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	for _, p := range cloudflareIPv4Prefixes {
		if p.Contains(addr) {
			return true
		}
	}
	return false
}
