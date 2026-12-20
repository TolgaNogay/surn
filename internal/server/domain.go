package server

import (
	"context"
	"net"
	"net/http"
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
