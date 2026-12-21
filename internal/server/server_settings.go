package server

import (
	"context"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"runtime"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type serverDetailsView struct {
	Hostname         string `json:"hostname"`
	OS               string `json:"os"`
	Arch             string `json:"arch"`
	CPUs             int    `json:"cpus"`
	DockerReady      bool   `json:"dockerReady"`
	MemoryUsedBytes  uint64 `json:"memoryUsedBytes"`
	MemoryTotalBytes uint64 `json:"memoryTotalBytes"`
}

type serverSettingsView struct {
	Name            string             `json:"name"`
	Description     string             `json:"description"`
	HasAddress      bool               `json:"hasAddress"`
	SSHUser         string             `json:"sshUser"`
	SSHPort         int                `json:"sshPort"`
	TimeoutSec      int                `json:"timeoutSec"`
	Timezone        string             `json:"timezone"`
	WildcardDomain  string             `json:"wildcardDomain"`
	Reachable       bool               `json:"reachable"`
	LastValidatedAt int64              `json:"lastValidatedAt"`
	UpdatedAt       int64              `json:"updatedAt"`
	Details         *serverDetailsView `json:"details,omitempty"`
}

func (s *server) resolveDefaultServerAddress(ctx context.Context) string {
	if gen, err := s.store.GeneralSettings(ctx); err == nil && gen.PublicIPv4 != "" {
		return gen.PublicIPv4
	}
	return "127.0.0.1"
}

func (s *server) buildServerSettingsView(ctx context.Context, withDetails bool) (serverSettingsView, error) {
	cfg, err := s.store.ServerSettings(ctx)
	if err != nil {
		return serverSettingsView{}, err
	}
	if len(cfg.SealedAddress) == 0 {
		addr := s.resolveDefaultServerAddress(ctx)
		if sealed, sealErr := auth.Seal(s.dataDir, "server:address", []byte(addr)); sealErr == nil {
			cfg.SealedAddress = sealed
			cfg, _ = s.store.SaveServerSettings(ctx, cfg, time.Now())
		}
	}
	view := serverSettingsView{
		Name:            cfg.Name,
		Description:     cfg.Description,
		HasAddress:      len(cfg.SealedAddress) > 0,
		SSHUser:         cfg.SSHUser,
		SSHPort:         cfg.SSHPort,
		TimeoutSec:      cfg.TimeoutSec,
		Timezone:        cfg.Timezone,
		WildcardDomain:  cfg.WildcardDomain,
		Reachable:       cfg.Reachable,
		LastValidatedAt: cfg.LastValidatedAt,
		UpdatedAt:       cfg.UpdatedAt,
	}
	if withDetails {
		view.Details = s.collectServerDetails(ctx)
	}
	return view, nil
}

func (s *server) collectServerDetails(ctx context.Context) *serverDetailsView {
	host, _ := os.Hostname()
	if host == "" {
		host = "localhost"
	}
	dockerReady := false
	if s.deploys != nil {
		dockerReady = s.deploys.Ready(ctx)
	}
	var memUsed, memTotal uint64
	if s.monitor != nil {
		snap, _, _ := s.monitor.Latest()
		memUsed = snap.Memory
		memTotal = snap.Capacity
	}
	return &serverDetailsView{
		Hostname:         host,
		OS:               runtime.GOOS,
		Arch:             runtime.GOARCH,
		CPUs:             runtime.NumCPU(),
		DockerReady:      dockerReady,
		MemoryUsedBytes:  memUsed,
		MemoryTotalBytes: memTotal,
	}
}

func (s *server) serverSettingsHandler(w http.ResponseWriter, r *http.Request) {
	view, err := s.buildServerSettingsView(r.Context(), false)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) serverAddressHandler(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.store.ServerSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	if len(cfg.SealedAddress) == 0 {
		addr := s.resolveDefaultServerAddress(r.Context())
		s.reply(w, r, http.StatusOK, map[string]string{"address": addr}, nil)
		return
	}
	plain, err := auth.Unseal(s.dataDir, "server:address", cfg.SealedAddress)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"address": string(plain)}, nil)
}

type serverSettingsInput struct {
	Name           string `json:"name"`
	Description    string `json:"description"`
	Address        string `json:"address"`
	SSHUser        string `json:"sshUser"`
	SSHPort        int    `json:"sshPort"`
	TimeoutSec     int    `json:"timeoutSec"`
	Timezone       string `json:"timezone"`
	WildcardDomain string `json:"wildcardDomain"`
}

func (s *server) saveServerSettingsHandler(w http.ResponseWriter, r *http.Request) {
	var in serverSettingsInput
	if !s.readJSON(w, r, &in) {
		return
	}
	cur, err := s.store.ServerSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}

	fields := make(map[string]problem.Code)
	name, nameErr := project.CleanName(in.Name)
	if nameErr != "" {
		fields["name"] = nameErr
	}
	desc, descErr := project.CleanDescription(in.Description)
	if descErr != "" {
		fields["description"] = descErr
	}
	addr := strings.TrimSpace(in.Address)
	if addr != "" {
		if _, parseErr := netip.ParseAddr(addr); parseErr != nil && !validTargetHost(addr) {
			fields["address"] = problem.HostInvalid
		}
	} else if len(cur.SealedAddress) == 0 {
		fields["address"] = problem.HostInvalid
	}

	sshUser := strings.TrimSpace(in.SSHUser)
	if sshUser == "" || len(sshUser) > 64 || strings.ContainsAny(sshUser, " \t\r\n") {
		fields["sshUser"] = problem.FormInvalid
	}
	if in.SSHPort < 1 || in.SSHPort > 65535 {
		fields["sshPort"] = problem.PortInvalid
	}
	if in.TimeoutSec < 1 || in.TimeoutSec > 300 {
		fields["timeoutSec"] = problem.LimitsInvalid
	}
	tz := strings.TrimSpace(in.Timezone)
	if tz == "" {
		tz = "UTC"
	}
	if _, err := time.LoadLocation(tz); err != nil {
		fields["timezone"] = problem.TimezoneInvalid
	}
	wildcard := strings.TrimRight(strings.TrimSpace(in.WildcardDomain), "/")
	if wildcard != "" {
		u, parseErr := url.Parse(wildcard)
		if parseErr != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
			fields["wildcardDomain"] = problem.DomainInvalid
		}
	}

	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	sealedAddr := cur.SealedAddress
	if addr != "" {
		sealedAddr, err = auth.Seal(s.dataDir, "server:address", []byte(addr))
		if err != nil {
			s.reply(w, r, http.StatusOK, nil, err)
			return
		}
	}

	_, err = s.store.SaveServerSettings(r.Context(), store.ServerSettings{
		Name:            name,
		Description:     desc,
		SealedAddress:   sealedAddr,
		SSHUser:         sshUser,
		SSHPort:         in.SSHPort,
		TimeoutSec:      in.TimeoutSec,
		Timezone:        tz,
		WildcardDomain:  wildcard,
		Reachable:       cur.Reachable,
		LastValidatedAt: cur.LastValidatedAt,
	}, time.Now())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "servers.update", name, "")
	view, err := s.buildServerSettingsView(r.Context(), false)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) validateServerHandler(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.store.ServerSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	now := time.Now()
	cfg.Reachable = true
	if s.deploys != nil {
		// Local host is reachable if panel runs; docker readiness is reported in details.
		_ = s.deploys.Ready(r.Context())
	}
	cfg.LastValidatedAt = now.Unix()
	if _, err := s.store.SaveServerSettings(r.Context(), cfg, now); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "servers.validate", cfg.Name, "")
	view, err := s.buildServerSettingsView(r.Context(), true)
	s.reply(w, r, http.StatusOK, view, err)
}

func (s *server) serverDetailsHandler(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.store.ServerSettings(r.Context())
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	now := time.Now()
	cfg.LastValidatedAt = now.Unix()
	if _, err := s.store.SaveServerSettings(r.Context(), cfg, now); err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	s.audit(r, "servers.details", cfg.Name, "")
	view, err := s.buildServerSettingsView(r.Context(), true)
	s.reply(w, r, http.StatusOK, view, err)
}
