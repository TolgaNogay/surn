package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// GeneralSettings holds instance-wide panel identity and public addresses.
type GeneralSettings struct {
	PanelURL   string `json:"panelUrl"`
	Name       string `json:"name"`
	Timezone   string `json:"timezone"`
	PublicIPv4 string `json:"publicIpv4"`
	PublicIPv6 string `json:"publicIpv6"`
	UpdatedAt  int64  `json:"updatedAt"`
}

// GeneralSettings returns the saved general settings or defaults when none exist yet.
func (s *Store) GeneralSettings(ctx context.Context) (GeneralSettings, error) {
	var out GeneralSettings
	err := s.db.QueryRowContext(ctx, `
		SELECT panel_url, name, timezone, public_ipv4, public_ipv6, updated_at
		FROM instance_settings WHERE id = 1`,
	).Scan(&out.PanelURL, &out.Name, &out.Timezone, &out.PublicIPv4, &out.PublicIPv6, &out.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return GeneralSettings{Name: "Surn", Timezone: "UTC"}, nil
	}
	return out, err
}

// SaveGeneralSettings persists instance-wide general settings.
func (s *Store) SaveGeneralSettings(ctx context.Context, in GeneralSettings, now time.Time) (GeneralSettings, error) {
	ts := now.Unix()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO instance_settings (id, panel_url, name, timezone, public_ipv4, public_ipv6, updated_at)
		VALUES (1, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			panel_url = excluded.panel_url,
			name = excluded.name,
			timezone = excluded.timezone,
			public_ipv4 = excluded.public_ipv4,
			public_ipv6 = excluded.public_ipv6,
			updated_at = excluded.updated_at`,
		in.PanelURL, in.Name, in.Timezone, in.PublicIPv4, in.PublicIPv6, ts,
	)
	if err != nil {
		return GeneralSettings{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}

// AdvancedSettings holds panel-wide access, network, interface, and storage policies.
type AdvancedSettings struct {
	Registration              string `json:"registration"`
	OAuthPasswordRegistration string `json:"oauthPasswordRegistration"`
	DestructiveConfirmation   string `json:"destructiveConfirmation"`
	Passkeys                  string `json:"passkeys"`
	APIAccess                 string `json:"apiAccess"`
	MCPServer                 string `json:"mcpServer"`
	AllowedIPs                string `json:"allowedIps"`
	DNSValidation             string `json:"dnsValidation"`
	CustomDNSServers          string `json:"customDnsServers"`
	AllowedInternalTargets    string `json:"allowedInternalTargets"`
	LocalhostTargets          string `json:"localhostTargets"`
	Navigation                string `json:"navigation"`
	AnonymousTelemetry        string `json:"anonymousTelemetry"`
	SponsorshipReminders      string `json:"sponsorshipReminders"`
	ImageStorage              string `json:"imageStorage"`
	ImageCDNURL               string `json:"imageCdnUrl"`
	DownloadMethod            string `json:"downloadMethod"`
	MonitorWarningPercent     int    `json:"monitorWarningPercent"`
	MonitorCriticalPercent    int    `json:"monitorCriticalPercent"`
	UpdatedAt                 int64  `json:"updatedAt"`
}

// DefaultAdvancedSettings returns the safe baseline policy set.
func DefaultAdvancedSettings() AdvancedSettings {
	return AdvancedSettings{
		Registration:              "disabled",
		OAuthPasswordRegistration: "allow",
		DestructiveConfirmation:   "two_step",
		Passkeys:                  "enabled",
		APIAccess:                 "disabled",
		MCPServer:                 "disabled",
		DNSValidation:             "enabled",
		LocalhostTargets:          "blocked",
		Navigation:                "spa",
		AnonymousTelemetry:        "enabled",
		SponsorshipReminders:      "enabled",
		ImageStorage:              "local",
		DownloadMethod:            "stream",
		MonitorWarningPercent:     80,
		MonitorCriticalPercent:    90,
	}
}

// AdvancedSettings returns saved advanced settings or defaults when none exist yet.
func (s *Store) AdvancedSettings(ctx context.Context) (AdvancedSettings, error) {
	var out AdvancedSettings
	err := s.db.QueryRowContext(ctx, `
		SELECT registration, oauth_password_registration, destructive_confirmation, passkeys,
		       api_access, mcp_server, allowed_ips, dns_validation, custom_dns_servers,
		       allowed_internal_targets, localhost_targets, navigation, anonymous_telemetry,
		       sponsorship_reminders, image_storage, image_cdn_url, download_method,
		       monitor_warning_percent, monitor_critical_percent, updated_at
		FROM advanced_settings WHERE id = 1`,
	).Scan(
		&out.Registration, &out.OAuthPasswordRegistration, &out.DestructiveConfirmation, &out.Passkeys,
		&out.APIAccess, &out.MCPServer, &out.AllowedIPs, &out.DNSValidation, &out.CustomDNSServers,
		&out.AllowedInternalTargets, &out.LocalhostTargets, &out.Navigation, &out.AnonymousTelemetry,
		&out.SponsorshipReminders, &out.ImageStorage, &out.ImageCDNURL, &out.DownloadMethod,
		&out.MonitorWarningPercent, &out.MonitorCriticalPercent, &out.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return DefaultAdvancedSettings(), nil
	}
	return out, err
}

// SaveAdvancedSettings persists panel-wide advanced settings.
func (s *Store) SaveAdvancedSettings(ctx context.Context, in AdvancedSettings, now time.Time) (AdvancedSettings, error) {
	if in.MonitorWarningPercent == 0 {
		in.MonitorWarningPercent = 80
	}
	if in.MonitorCriticalPercent == 0 {
		in.MonitorCriticalPercent = 90
	}
	ts := now.Unix()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO advanced_settings (
			id, registration, oauth_password_registration, destructive_confirmation, passkeys,
			api_access, mcp_server, allowed_ips, dns_validation, custom_dns_servers,
			allowed_internal_targets, localhost_targets, navigation, anonymous_telemetry,
			sponsorship_reminders, image_storage, image_cdn_url, download_method,
			monitor_warning_percent, monitor_critical_percent, updated_at
		) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			registration = excluded.registration,
			oauth_password_registration = excluded.oauth_password_registration,
			destructive_confirmation = excluded.destructive_confirmation,
			passkeys = excluded.passkeys,
			api_access = excluded.api_access,
			mcp_server = excluded.mcp_server,
			allowed_ips = excluded.allowed_ips,
			dns_validation = excluded.dns_validation,
			custom_dns_servers = excluded.custom_dns_servers,
			allowed_internal_targets = excluded.allowed_internal_targets,
			localhost_targets = excluded.localhost_targets,
			navigation = excluded.navigation,
			anonymous_telemetry = excluded.anonymous_telemetry,
			sponsorship_reminders = excluded.sponsorship_reminders,
			image_storage = excluded.image_storage,
			image_cdn_url = excluded.image_cdn_url,
			download_method = excluded.download_method,
			monitor_warning_percent = excluded.monitor_warning_percent,
			monitor_critical_percent = excluded.monitor_critical_percent,
			updated_at = excluded.updated_at`,
		in.Registration, in.OAuthPasswordRegistration, in.DestructiveConfirmation, in.Passkeys,
		in.APIAccess, in.MCPServer, in.AllowedIPs, in.DNSValidation, in.CustomDNSServers,
		in.AllowedInternalTargets, in.LocalhostTargets, in.Navigation, in.AnonymousTelemetry,
		in.SponsorshipReminders, in.ImageStorage, in.ImageCDNURL, in.DownloadMethod,
		in.MonitorWarningPercent, in.MonitorCriticalPercent, ts,
	)
	if err != nil {
		return AdvancedSettings{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}

// ScanningSettings configures container image vulnerability scan enforcement rules.
type ScanningSettings struct {
	BlockDeploys string `json:"blockDeploys"`
	OnError      string `json:"onError"`
	CountMedium  string `json:"countMedium"`
	UpdatedAt    int64  `json:"updatedAt"`
}

// DefaultScanningSettings returns the default permissive scan rule set.
func DefaultScanningSettings() ScanningSettings {
	return ScanningSettings{
		BlockDeploys: "off",
		OnError:      "deploy",
		CountMedium:  "no",
	}
}

// ScanningSettings returns saved image scanning rules or defaults when none exist yet.
func (s *Store) ScanningSettings(ctx context.Context) (ScanningSettings, error) {
	var out ScanningSettings
	err := s.db.QueryRowContext(ctx, `
		SELECT block_deploys, on_error, count_medium, updated_at
		FROM scanning_settings WHERE id = 1`,
	).Scan(&out.BlockDeploys, &out.OnError, &out.CountMedium, &out.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return DefaultScanningSettings(), nil
	}
	return out, err
}

// SaveScanningSettings persists image scanning rules.
func (s *Store) SaveScanningSettings(ctx context.Context, in ScanningSettings, now time.Time) (ScanningSettings, error) {
	ts := now.Unix()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO scanning_settings (id, block_deploys, on_error, count_medium, updated_at)
		VALUES (1, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			block_deploys = excluded.block_deploys,
			on_error = excluded.on_error,
			count_medium = excluded.count_medium,
			updated_at = excluded.updated_at`,
		in.BlockDeploys, in.OnError, in.CountMedium, ts,
	)
	if err != nil {
		return ScanningSettings{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}

// UpdateSettings configures panel release channel and automatic update schedules.
type UpdateSettings struct {
	Channel          string `json:"channel"`
	CheckFrequency   string `json:"checkFrequency"`
	DockerRegistry   string `json:"dockerRegistry"`
	AutomaticUpdates string `json:"automaticUpdates"`
	UpdateFrequency  string `json:"updateFrequency"`
	LastCheckedAt    int64  `json:"lastCheckedAt"`
	LatestVersion    string `json:"latestVersion"`
	UpdatedAt        int64  `json:"updatedAt"`
}

// DefaultUpdateSettings returns the default stable release update configuration.
func DefaultUpdateSettings() UpdateSettings {
	return UpdateSettings{
		Channel:          "stable",
		CheckFrequency:   "0 * * * *",
		DockerRegistry:   "dockerhub",
		AutomaticUpdates: "enabled",
		UpdateFrequency:  "18 0 * * *",
	}
}

// UpdateSettings returns saved update preferences or defaults when none exist yet.
func (s *Store) UpdateSettings(ctx context.Context) (UpdateSettings, error) {
	var out UpdateSettings
	err := s.db.QueryRowContext(ctx, `
		SELECT channel, check_frequency, docker_registry, automatic_updates,
		       update_frequency, last_checked_at, latest_version, updated_at
		FROM update_settings WHERE id = 1`,
	).Scan(
		&out.Channel, &out.CheckFrequency, &out.DockerRegistry, &out.AutomaticUpdates,
		&out.UpdateFrequency, &out.LastCheckedAt, &out.LatestVersion, &out.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return DefaultUpdateSettings(), nil
	}
	return out, err
}

// SaveUpdateSettings persists update preferences and check metadata.
func (s *Store) SaveUpdateSettings(ctx context.Context, in UpdateSettings, now time.Time) (UpdateSettings, error) {
	ts := now.Unix()
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO update_settings (
			id, channel, check_frequency, docker_registry, automatic_updates,
			update_frequency, last_checked_at, latest_version, updated_at
		) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			channel = excluded.channel,
			check_frequency = excluded.check_frequency,
			docker_registry = excluded.docker_registry,
			automatic_updates = excluded.automatic_updates,
			update_frequency = excluded.update_frequency,
			last_checked_at = excluded.last_checked_at,
			latest_version = excluded.latest_version,
			updated_at = excluded.updated_at`,
		in.Channel, in.CheckFrequency, in.DockerRegistry, in.AutomaticUpdates,
		in.UpdateFrequency, in.LastCheckedAt, in.LatestVersion, ts,
	)
	if err != nil {
		return UpdateSettings{}, err
	}
	in.UpdatedAt = ts
	return in, nil
}
