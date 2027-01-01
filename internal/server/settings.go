package server

import (
	"context"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"
	_ "time/tzdata"

	"surn/internal/backup"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
	"surn/internal/version"
)

func (s *server) generalSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	out, err := s.store.GeneralSettings(r.Context())
	if err == nil && out.PanelURL == "" && s.trustedOrigin != "" {
		out.PanelURL = s.trustedOrigin
	}
	s.reply(w, r, http.StatusOK, out, err)
}

func (s *server) updateGeneralSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in store.GeneralSettings
	if !s.readJSON(w, r, &in) {
		return
	}

	fields := map[string]problem.Code{}

	in.PanelURL = strings.TrimSpace(in.PanelURL)
	if in.PanelURL != "" {
		u, err := url.Parse(in.PanelURL)
		if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			fields["panelUrl"] = problem.PanelURLInvalid
		} else {
			in.PanelURL = strings.TrimRight(u.String(), "/")
		}
	}

	var wrong problem.Code
	in.Name, wrong = project.CleanName(in.Name)
	if wrong != "" {
		fields["name"] = wrong
	}

	in.Timezone = strings.TrimSpace(in.Timezone)
	if in.Timezone == "" {
		fields["timezone"] = problem.TimezoneInvalid
	} else if _, err := time.LoadLocation(in.Timezone); err != nil {
		fields["timezone"] = problem.TimezoneInvalid
	}

	in.PublicIPv4 = strings.TrimSpace(in.PublicIPv4)
	if in.PublicIPv4 != "" {
		addr, err := netip.ParseAddr(in.PublicIPv4)
		if err != nil || !addr.Is4() {
			fields["publicIpv4"] = problem.IPv4Invalid
		} else {
			in.PublicIPv4 = addr.String()
		}
	}

	in.PublicIPv6 = strings.TrimSpace(in.PublicIPv6)
	if in.PublicIPv6 != "" {
		addr, err := netip.ParseAddr(in.PublicIPv6)
		if err != nil || !addr.Is6() {
			fields["publicIpv6"] = problem.IPv6Invalid
		} else {
			in.PublicIPv6 = addr.String()
		}
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	saved, err := s.store.SaveGeneralSettings(r.Context(), in, time.Now())
	if err == nil {
		s.audit(r, "settings.general.update", saved.Name, "")
	}
	s.reply(w, r, http.StatusOK, saved, err)
}

func (s *server) detectGeneralIPs(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	detector := s.ipDetector
	if detector == nil {
		detector = defaultDetectPublicIPs
	}
	ipv4, ipv6 := detector(r.Context())

	cur, err := s.store.GeneralSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, cur, err)
		return
	}
	if ipv4 != "" {
		cur.PublicIPv4 = ipv4
	}
	if ipv6 != "" {
		cur.PublicIPv6 = ipv6
	}
	if cur.PanelURL == "" && s.trustedOrigin != "" {
		cur.PanelURL = s.trustedOrigin
	}
	saved, err := s.store.SaveGeneralSettings(r.Context(), cur, time.Now())
	if err == nil {
		s.audit(r, "settings.general.detect", "", cur.PublicIPv4)
	}
	s.reply(w, r, http.StatusOK, saved, err)
}

func defaultDetectPublicIPs(ctx context.Context) (string, string) {
	var (
		ipv4, ipv6 string
		wg         sync.WaitGroup
	)
	wg.Add(2)
	go func() {
		defer wg.Done()
		if addr, ok := fetchPublicIP(ctx, "https://api4.ipify.org"); ok && addr.Is4() {
			ipv4 = addr.String()
		}
	}()
	go func() {
		defer wg.Done()
		if addr, ok := fetchPublicIP(ctx, "https://api6.ipify.org"); ok && addr.Is6() {
			ipv6 = addr.String()
		}
	}()
	wg.Wait()

	if ipv4 == "" || ipv6 == "" {
		local4, local6 := fallbackInterfaceIPs()
		if ipv4 == "" {
			ipv4 = local4
		}
		if ipv6 == "" {
			ipv6 = local6
		}
	}
	return ipv4, ipv6
}

func fetchPublicIP(ctx context.Context, endpoint string) (netip.Addr, bool) {
	reqCtx, cancel := context.WithTimeout(ctx, 2500*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(reqCtx, http.MethodGet, endpoint, nil)
	if err != nil {
		return netip.Addr{}, false
	}
	resp, err := (&http.Client{Timeout: 2500 * time.Millisecond}).Do(req)
	if err != nil {
		return netip.Addr{}, false
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return netip.Addr{}, false
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 128))
	if err != nil {
		return netip.Addr{}, false
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(string(body)))
	return addr, err == nil
}

func fallbackInterfaceIPs() (string, string) {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return "", ""
	}
	var v4, v6 string
	for _, a := range addrs {
		ipNet, ok := a.(*net.IPNet)
		if !ok || ipNet.IP.IsLoopback() || ipNet.IP.IsLinkLocalUnicast() {
			continue
		}
		addr, ok := netip.AddrFromSlice(ipNet.IP)
		if !ok {
			continue
		}
		addr = addr.Unmap()
		if addr.Is4() && v4 == "" {
			v4 = addr.String()
		} else if addr.Is6() && v6 == "" && addr.IsGlobalUnicast() {
			v6 = addr.String()
		}
	}
	return v4, v6
}

func (s *server) advancedSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	out, err := s.store.AdvancedSettings(r.Context())
	s.reply(w, r, http.StatusOK, out, err)
}

func (s *server) updateAdvancedSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in store.AdvancedSettings
	if !s.readJSON(w, r, &in) {
		return
	}
	if in.MonitorWarningPercent == 0 {
		in.MonitorWarningPercent = 80
	}
	if in.MonitorCriticalPercent == 0 {
		in.MonitorCriticalPercent = 90
	}

	fields := map[string]problem.Code{}
	checkEnum := func(field, val string, allowed ...string) {
		for _, okVal := range allowed {
			if val == okVal {
				return
			}
		}
		fields[field] = problem.FormInvalid
	}

	checkEnum("registration", in.Registration, "disabled", "enabled")
	checkEnum("oauthPasswordRegistration", in.OAuthPasswordRegistration, "allow", "oauth_only")
	checkEnum("destructiveConfirmation", in.DestructiveConfirmation, "two_step", "password_only")
	checkEnum("passkeys", in.Passkeys, "enabled", "disabled")
	checkEnum("apiAccess", in.APIAccess, "disabled", "enabled")
	checkEnum("mcpServer", in.MCPServer, "disabled", "enabled")
	checkEnum("dnsValidation", in.DNSValidation, "enabled", "disabled")
	checkEnum("localhostTargets", in.LocalhostTargets, "blocked", "allowed")
	checkEnum("navigation", in.Navigation, "spa", "standard")
	checkEnum("anonymousTelemetry", in.AnonymousTelemetry, "enabled", "disabled")
	checkEnum("sponsorshipReminders", in.SponsorshipReminders, "enabled", "disabled")
	checkEnum("imageStorage", in.ImageStorage, "local", "s3")
	checkEnum("downloadMethod", in.DownloadMethod, "stream", "presigned")
	if in.MonitorWarningPercent < 1 || in.MonitorWarningPercent >= in.MonitorCriticalPercent || in.MonitorWarningPercent > 98 {
		fields["monitorWarningPercent"] = problem.FormInvalid
	}
	if in.MonitorCriticalPercent < 2 || in.MonitorCriticalPercent > 99 || in.MonitorCriticalPercent <= in.MonitorWarningPercent {
		fields["monitorCriticalPercent"] = problem.FormInvalid
	}

	var err error
	in.AllowedIPs, err = cleanIPOrCIDRList(in.AllowedIPs, true)
	if err != nil {
		fields["allowedIps"] = problem.IPListInvalid
	}

	in.CustomDNSServers, err = cleanIPOrCIDRList(in.CustomDNSServers, false)
	if err != nil {
		fields["customDnsServers"] = problem.IPListInvalid
	}

	in.AllowedInternalTargets, err = cleanTargetList(in.AllowedInternalTargets)
	if err != nil {
		fields["allowedInternalTargets"] = problem.TargetListInvalid
	}

	in.ImageCDNURL = strings.TrimSpace(in.ImageCDNURL)
	if in.ImageCDNURL != "" {
		u, parseErr := url.Parse(in.ImageCDNURL)
		if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			fields["imageCdnUrl"] = problem.PanelURLInvalid
		} else {
			in.ImageCDNURL = strings.TrimRight(u.String(), "/")
		}
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	saved, err := s.store.SaveAdvancedSettings(r.Context(), in, time.Now())
	if err == nil {
		s.audit(r, "settings.advanced.update", "", "")
	}
	s.reply(w, r, http.StatusOK, saved, err)
}

func splitListTokens(raw string) []string {
	parts := strings.FieldsFunc(raw, func(r rune) bool {
		return r == ',' || r == '\n' || r == '\r' || r == ';'
	})
	var out []string
	for _, p := range parts {
		if tok := strings.TrimSpace(p); tok != "" {
			out = append(out, tok)
		}
	}
	return out
}

func cleanIPOrCIDRList(raw string, allowCIDR bool) (string, error) {
	tokens := splitListTokens(raw)
	cleaned := make([]string, 0, len(tokens))
	for _, tok := range tokens {
		if allowCIDR && strings.Contains(tok, "/") {
			pfx, err := netip.ParsePrefix(tok)
			if err != nil {
				return "", err
			}
			cleaned = append(cleaned, pfx.Masked().String())
			continue
		}
		addr, err := netip.ParseAddr(tok)
		if err != nil {
			return "", err
		}
		cleaned = append(cleaned, addr.String())
	}
	return strings.Join(cleaned, ", "), nil
}

func cleanTargetList(raw string) (string, error) {
	tokens := splitListTokens(raw)
	cleaned := make([]string, 0, len(tokens))
	for _, tok := range tokens {
		if pfx, err := netip.ParsePrefix(tok); err == nil {
			cleaned = append(cleaned, pfx.Masked().String())
			continue
		}
		if addr, err := netip.ParseAddr(tok); err == nil {
			cleaned = append(cleaned, addr.String())
			continue
		}
		if !validTargetHost(tok) {
			return "", io.ErrUnexpectedEOF
		}
		cleaned = append(cleaned, strings.ToLower(tok))
	}
	return strings.Join(cleaned, ", "), nil
}

func validTargetHost(host string) bool {
	if host == "" || strings.ContainsAny(host, " \t/\\:@?#") {
		return false
	}
	for _, label := range strings.Split(host, ".") {
		if label == "" || len(label) > 63 || strings.HasPrefix(label, "-") || strings.HasSuffix(label, "-") {
			return false
		}
		for _, r := range label {
			if !((r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-') {
				return false
			}
		}
	}
	return true
}

const currentPanelVersion = version.Current

type updateSettingsView struct {
	store.UpdateSettings
	CurrentVersion string `json:"currentVersion"`
	UpToDate       bool   `json:"upToDate"`
	ReleaseID      string `json:"releaseId"`
}

func makeUpdateView(u store.UpdateSettings) updateSettingsView {
	latest := u.LatestVersion
	if latest == "" {
		latest = currentPanelVersion
	}
	return updateSettingsView{
		UpdateSettings: u,
		CurrentVersion: currentPanelVersion,
		UpToDate:       !newerRelease(latest, currentPanelVersion),
		ReleaseID:      releaseKey(latest),
	}
}

func (s *server) updateSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	out, err := s.store.UpdateSettings(r.Context())
	s.reply(w, r, http.StatusOK, makeUpdateView(out), err)
}

func (s *server) saveUpdateSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	s.updateMu.Lock()
	defer s.updateMu.Unlock()
	var in store.UpdateSettings
	if !s.readJSON(w, r, &in) {
		return
	}

	cur, err := s.store.UpdateSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, cur, err)
		return
	}

	fields := map[string]problem.Code{}
	checkOpt := func(field, val string, allowed ...string) {
		for _, okVal := range allowed {
			if val == okVal {
				return
			}
		}
		fields[field] = problem.FormInvalid
	}

	checkOpt("channel", in.Channel, "stable", "nightly")
	checkOpt("dockerRegistry", in.DockerRegistry, "dockerhub", "ghcr")
	checkOpt("automaticUpdates", in.AutomaticUpdates, "enabled", "disabled")

	in.CheckFrequency, err = cleanCron(in.CheckFrequency)
	if err != nil {
		fields["checkFrequency"] = problem.CronInvalid
	}

	in.UpdateFrequency, err = cleanCron(in.UpdateFrequency)
	if err != nil {
		fields["updateFrequency"] = problem.CronInvalid
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	in.LastCheckedAt = cur.LastCheckedAt
	in.LatestVersion = cur.LatestVersion
	if in.Channel != cur.Channel {
		in.LastCheckedAt = 0
		in.LatestVersion = ""
		s.updateAttempt = time.Time{}
	}
	saved, err := s.store.SaveUpdateSettings(r.Context(), in, time.Now())
	if err == nil {
		s.audit(r, "settings.updates.update", saved.Channel, "")
	}
	s.reply(w, r, http.StatusOK, makeUpdateView(saved), err)
}

func (s *server) checkUpdates(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	s.updateMu.Lock()
	defer s.updateMu.Unlock()
	cur, err := s.store.UpdateSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, cur, err)
		return
	}

	saved, err := s.refreshRelease(r.Context(), cur)
	if err == nil {
		s.audit(r, "settings.updates.check", saved.LatestVersion, "")
	}
	s.reply(w, r, http.StatusOK, makeUpdateView(saved), err)
}

func cleanCron(raw string) (string, error) {
	normalized := strings.Join(strings.Fields(raw), " ")
	if !backup.ValidCron(normalized) {
		return "", io.ErrUnexpectedEOF
	}
	return normalized, nil
}

func (s *server) scanningSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	out, err := s.store.ScanningSettings(r.Context())
	s.reply(w, r, http.StatusOK, out, err)
}

func (s *server) saveScanningSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	var in store.ScanningSettings
	if !s.readJSON(w, r, &in) {
		return
	}

	fields := map[string]problem.Code{}
	checkOpt := func(field, val string, allowed ...string) {
		for _, okVal := range allowed {
			if val == okVal {
				return
			}
		}
		fields[field] = problem.FormInvalid
	}
	checkOpt("blockDeploys", in.BlockDeploys, "off", "on", "strict")
	checkOpt("onError", in.OnError, "deploy", "block")
	checkOpt("countMedium", in.CountMedium, "yes", "no")

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	saved, err := s.store.SaveScanningSettings(r.Context(), in, time.Now())
	if err == nil {
		s.audit(r, "settings.scanning.update", saved.BlockDeploys, "")
	}
	s.reply(w, r, http.StatusOK, saved, err)
}
