package server

import (
	"fmt"
	"net/http"
	"net/netip"
	"strings"
)

// ParseTrustedProxies parses a comma-separated list of IPs, CIDRs, or the aliases
// "loopback" and "private" into network prefixes.
func ParseTrustedProxies(spec string) ([]netip.Prefix, error) {
	if strings.TrimSpace(spec) == "" {
		return nil, nil
	}
	var out []netip.Prefix
	for part := range strings.SplitSeq(spec, ",") {
		token := strings.TrimSpace(part)
		if token == "" {
			continue
		}
		switch strings.ToLower(token) {
		case "loopback":
			out = append(out,
				netip.MustParsePrefix("127.0.0.0/8"),
				netip.MustParsePrefix("::1/128"),
			)
		case "private":
			out = append(out,
				netip.MustParsePrefix("10.0.0.0/8"),
				netip.MustParsePrefix("172.16.0.0/12"),
				netip.MustParsePrefix("192.168.0.0/16"),
				netip.MustParsePrefix("fc00::/7"),
			)
		default:
			if strings.Contains(token, "/") {
				p, err := netip.ParsePrefix(token)
				if err != nil {
					return nil, fmt.Errorf("invalid proxy CIDR %q: %w", token, err)
				}
				out = append(out, p.Masked())
				continue
			}
			ip, err := netip.ParseAddr(token)
			if err != nil {
				return nil, fmt.Errorf("invalid proxy IP %q: %w", token, err)
			}
			ip = ip.Unmap()
			out = append(out, netip.PrefixFrom(ip, ip.BitLen()))
		}
	}
	return out, nil
}

func (s *server) isTrustedProxy(ip netip.Addr) bool {
	if !ip.IsValid() || len(s.trustedProxies) == 0 {
		return false
	}
	ip = ip.Unmap()
	for _, p := range s.trustedProxies {
		if p.Contains(ip) {
			return true
		}
	}
	return false
}

func parseRemoteIP(remoteAddr string) (netip.Addr, bool) {
	if ap, err := netip.ParseAddrPort(remoteAddr); err == nil {
		return ap.Addr().Unmap().WithZone(""), true
	}
	if ip, err := netip.ParseAddr(strings.TrimSpace(remoteAddr)); err == nil {
		return ip.Unmap().WithZone(""), true
	}
	return netip.Addr{}, false
}

func formatClientKey(addr netip.Addr) string {
	addr = addr.Unmap().WithZone("")
	if addr.Is4() {
		return addr.String()
	}
	prefix, _ := addr.Prefix(64)
	return prefix.String()
}

func (s *server) clientIP(r *http.Request) (netip.Addr, bool) {
	peer, ok := parseRemoteIP(r.RemoteAddr)
	if !ok {
		return netip.Addr{}, false
	}
	if !s.isTrustedProxy(peer) {
		return peer, true
	}

	var hops []string
	for _, header := range r.Header.Values("X-Forwarded-For") {
		for item := range strings.SplitSeq(header, ",") {
			if trimmed := strings.TrimSpace(item); trimmed != "" {
				hops = append(hops, trimmed)
			}
		}
	}
	for i := len(hops) - 1; i >= 0; i-- {
		hop, err := netip.ParseAddr(hops[i])
		if err != nil {
			break
		}
		hop = hop.Unmap().WithZone("")
		if !s.isTrustedProxy(hop) {
			return hop, true
		}
	}
	if realIP := strings.TrimSpace(r.Header.Get("X-Real-IP")); realIP != "" {
		if ip, err := netip.ParseAddr(realIP); err == nil {
			ip = ip.Unmap().WithZone("")
			if !s.isTrustedProxy(ip) {
				return ip, true
			}
		}
	}
	return peer, true
}

func (s *server) clientKey(r *http.Request) string {
	if ip, ok := s.clientIP(r); ok {
		return formatClientKey(ip)
	}
	return clientKey(r.RemoteAddr)
}

func (s *server) isHTTPS(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	peer, ok := parseRemoteIP(r.RemoteAddr)
	if !ok || !s.isTrustedProxy(peer) {
		return false
	}
	proto, _, _ := strings.Cut(r.Header.Get("X-Forwarded-Proto"), ",")
	return strings.EqualFold(strings.TrimSpace(proto), "https")
}
