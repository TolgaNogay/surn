package server

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strconv"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type serverNodeView struct {
	ID              int64  `json:"id"`
	IsLocal         bool   `json:"isLocal"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	Provider        string `json:"provider"`
	HasAddress      bool   `json:"hasAddress"`
	SSHKeyID        int64  `json:"sshKeyId"`
	SSHUser         string `json:"sshUser"`
	SSHPort         int    `json:"sshPort"`
	TimeoutSec      int    `json:"timeoutSec"`
	Timezone        string `json:"timezone"`
	WildcardDomain  string `json:"wildcardDomain"`
	ImageScanning   bool   `json:"imageScanning"`
	Reachable       bool   `json:"reachable"`
	DockerReady     bool   `json:"dockerReady"`
	Resources       int    `json:"resources"`
	LastValidatedAt int64  `json:"lastValidatedAt"`
	UpdatedAt       int64  `json:"updatedAt"`
}

func remoteNodeLabel(id int64) string {
	return fmt.Sprintf("remote-server:%d:address", id)
}

func toRemoteNodeView(r store.RemoteServer) serverNodeView {
	return serverNodeView{
		ID:              r.ID,
		IsLocal:         false,
		Name:            r.Name,
		Description:     r.Description,
		Provider:        r.Provider,
		HasAddress:      len(r.SealedAddress) > 0,
		SSHKeyID:        r.SSHKeyID,
		SSHUser:         r.SSHUser,
		SSHPort:         r.SSHPort,
		TimeoutSec:      r.TimeoutSec,
		Timezone:        r.Timezone,
		WildcardDomain:  r.WildcardDomain,
		ImageScanning:   r.ImageScanning,
		Reachable:       r.Reachable,
		DockerReady:     r.Reachable,
		Resources:       0,
		LastValidatedAt: r.LastValidatedAt,
		UpdatedAt:       r.UpdatedAt,
	}
}

func (s *server) serverNodesHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	local, err := s.buildServerSettingsView(ctx, false)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	totalResources, _ := s.store.TotalResources(ctx)
	dockerReady := s.deploys != nil && s.deploys.Ready(ctx)

	list := []serverNodeView{{
		ID:              0,
		IsLocal:         true,
		Name:            local.Name,
		Description:     local.Description,
		Provider:        "local",
		HasAddress:      local.HasAddress,
		SSHUser:         local.SSHUser,
		SSHPort:         local.SSHPort,
		TimeoutSec:      local.TimeoutSec,
		Timezone:        local.Timezone,
		WildcardDomain:  local.WildcardDomain,
		Reachable:       local.Reachable,
		DockerReady:     dockerReady,
		Resources:       totalResources,
		LastValidatedAt: local.LastValidatedAt,
		UpdatedAt:       local.UpdatedAt,
	}}

	remotes, err := s.store.RemoteServers(ctx)
	if err != nil {
		s.reply(w, r, http.StatusOK, nil, err)
		return
	}
	for _, rm := range remotes {
		list = append(list, toRemoteNodeView(rm))
	}
	s.reply(w, r, http.StatusOK, list, nil)
}

type remoteServerInput struct {
	Name           string `json:"name"`
	Description    string `json:"description"`
	Provider       string `json:"provider"`
	Address        string `json:"address"`
	SSHKeyID       int64  `json:"sshKeyId"`
	SSHUser        string `json:"sshUser"`
	SSHPort        int    `json:"sshPort"`
	TimeoutSec     int    `json:"timeoutSec"`
	Timezone       string `json:"timezone"`
	WildcardDomain string `json:"wildcardDomain"`
	ImageScanning  bool   `json:"imageScanning"`
}

func (s *server) cleanRemoteServerInput(ctx context.Context, in remoteServerInput, requireAddress bool) (store.RemoteServer, string, map[string]problem.Code) {
	fields := map[string]problem.Code{}
	name, nameErr := project.CleanName(in.Name)
	if nameErr != "" {
		fields["name"] = nameErr
	}
	desc, descErr := project.CleanDescription(in.Description)
	if descErr != "" {
		fields["description"] = descErr
	}
	provider := strings.ToLower(strings.TrimSpace(in.Provider))
	if provider == "" {
		provider = "manual"
	}
	switch provider {
	case "manual", "hetzner", "digitalocean", "hostinger":
	default:
		fields["provider"] = problem.FormInvalid
	}

	addr := strings.TrimSpace(in.Address)
	if addr != "" {
		if _, parseErr := netip.ParseAddr(addr); parseErr != nil && !validTargetHost(addr) {
			fields["address"] = problem.HostInvalid
		}
	} else if requireAddress {
		fields["address"] = problem.HostInvalid
	}

	if in.SSHKeyID > 0 {
		if _, err := s.store.SSHKey(ctx, in.SSHKeyID); err != nil {
			fields["sshKeyId"] = problem.SSHKeyInvalid
		}
	}

	sshUser := strings.TrimSpace(in.SSHUser)
	if sshUser == "" {
		sshUser = "root"
	}
	if len(sshUser) > 64 || strings.ContainsAny(sshUser, " \t\r\n") {
		fields["sshUser"] = problem.FormInvalid
	}

	sshPort := in.SSHPort
	if sshPort == 0 {
		sshPort = 22
	}
	if sshPort < 1 || sshPort > 65535 {
		fields["sshPort"] = problem.PortInvalid
	}

	timeoutSec := in.TimeoutSec
	if timeoutSec == 0 {
		timeoutSec = 10
	}
	if timeoutSec < 1 || timeoutSec > 300 {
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

	return store.RemoteServer{
		Name:           name,
		Description:    desc,
		Provider:       provider,
		SSHKeyID:       in.SSHKeyID,
		SSHUser:        sshUser,
		SSHPort:        sshPort,
		TimeoutSec:     timeoutSec,
		Timezone:       tz,
		WildcardDomain: wildcard,
		ImageScanning:  in.ImageScanning,
	}, addr, fields
}

func probeTCPAddress(ctx context.Context, addr string, port int, timeoutSec int) bool {
	if addr == "" || port <= 0 {
		return false
	}
	dur := time.Duration(min(max(timeoutSec, 1), 5)) * time.Second
	dialCtx, cancel := context.WithTimeout(ctx, dur)
	defer cancel()
	var d net.Dialer
	conn, err := d.DialContext(dialCtx, "tcp", net.JoinHostPort(addr, strconv.Itoa(port)))
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

func (s *server) createServerNodeHandler(w http.ResponseWriter, r *http.Request) {
	var in remoteServerInput
	if !s.readJSON(w, r, &in) {
		return
	}
	clean, addr, fields := s.cleanRemoteServerInput(r.Context(), in, true)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	now := time.Now()
	clean.SealedAddress = []byte{}
	clean.Reachable = probeTCPAddress(r.Context(), addr, clean.SSHPort, clean.TimeoutSec)
	clean.LastValidatedAt = now.Unix()

	created, err := s.store.CreateRemoteServer(r.Context(), clean, now)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	sealed, sealErr := auth.Seal(s.dataDir, remoteNodeLabel(created.ID), []byte(addr))
	if sealErr != nil {
		_ = s.store.DeleteRemoteServer(r.Context(), created.ID)
		internalError(w, r, sealErr)
		return
	}
	created.SealedAddress = sealed
	created, err = s.store.UpdateRemoteServer(r.Context(), created.ID, created, now)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	s.audit(r, "server.create", strconv.FormatInt(created.ID, 10), created.Name)
	s.reply(w, r, http.StatusCreated, toRemoteNodeView(created), nil)
}

func (s *server) updateServerNodeHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.RemoteServer(r.Context(), id)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	var in remoteServerInput
	if !s.readJSON(w, r, &in) {
		return
	}
	clean, addr, fields := s.cleanRemoteServerInput(r.Context(), in, len(cur.SealedAddress) == 0)
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}
	clean.SealedAddress = cur.SealedAddress
	clean.Reachable = cur.Reachable
	clean.LastValidatedAt = cur.LastValidatedAt
	if addr != "" {
		sealed, sealErr := auth.Seal(s.dataDir, remoteNodeLabel(id), []byte(addr))
		if sealErr != nil {
			internalError(w, r, sealErr)
			return
		}
		clean.SealedAddress = sealed
	}
	updated, err := s.store.UpdateRemoteServer(r.Context(), id, clean, time.Now())
	if err == nil {
		s.audit(r, "server.update", strconv.FormatInt(id, 10), updated.Name)
	}
	s.reply(w, r, http.StatusOK, toRemoteNodeView(updated), err)
}

func (s *server) deleteServerNodeHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteRemoteServer(r.Context(), id)
	if err == nil {
		s.audit(r, "server.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) serverNodeAddressHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.RemoteServer(r.Context(), id)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	plain, err := auth.Unseal(s.dataDir, remoteNodeLabel(id), cur.SealedAddress)
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.reply(w, r, http.StatusOK, map[string]string{"address": string(plain)}, nil)
}

func (s *server) validateServerNodeHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	cur, err := s.store.RemoteServer(r.Context(), id)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	plain, err := auth.Unseal(s.dataDir, remoteNodeLabel(id), cur.SealedAddress)
	if err != nil {
		internalError(w, r, err)
		return
	}
	now := time.Now()
	cur.Reachable = probeTCPAddress(r.Context(), string(plain), cur.SSHPort, cur.TimeoutSec)
	cur.LastValidatedAt = now.Unix()
	updated, err := s.store.UpdateRemoteServer(r.Context(), id, cur, now)
	if err == nil {
		s.audit(r, "server.validate", strconv.FormatInt(id, 10), updated.Name)
	}
	s.reply(w, r, http.StatusOK, toRemoteNodeView(updated), err)
}
