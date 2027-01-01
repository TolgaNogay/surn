package server

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"regexp"
	"strings"
	"time"

	"surn/internal/addons"
	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/store"
)

type addonHooks struct {
	Status          func(ctx context.Context, prefix, id string) addons.RuntimeStatus
	Start           func(ctx context.Context, prefix, id, token, hostname string) error
	StartWithImage  func(ctx context.Context, prefix, id, token, hostname, image string) error
	Update          func(ctx context.Context, prefix, id, token, hostname string) error
	UpdateWithImage func(ctx context.Context, prefix, id, token, hostname, image string) error
	StartCustom     func(ctx context.Context, prefix string, spec addons.CustomSpec) error
	Stop            func(ctx context.Context, prefix, id string) error
	Remove          func(ctx context.Context, prefix, id string) error
}

type addonConfig struct {
	Custom      bool   `json:"custom,omitempty"`
	Name        string `json:"name,omitempty"`
	Description string `json:"description,omitempty"`
	Image       string `json:"image,omitempty"`
	Command     string `json:"command,omitempty"`
	Ports       string `json:"ports,omitempty"`
	Hostname    string `json:"hostname,omitempty"`
}

var customSlugPattern = regexp.MustCompile(`[^a-z0-9]+`)

const addonOperationTimeout = 5 * time.Minute

func makeCustomAddonID(name string) string {
	slug := strings.Trim(customSlugPattern.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if slug == "" {
		slug = "plugin"
	}
	if len(slug) > 32 {
		slug = slug[:32]
	}
	return "custom-" + slug
}

func (s *server) addonsHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	savedMap, err := s.store.ServerAddons(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	prefix := s.mailPrefix(ctx)
	statusFn := s.addonHooks.Status
	if statusFn == nil {
		statusFn = func(ctx context.Context, p, id string) addons.RuntimeStatus {
			return addons.Status(ctx, p, id)
		}
	}
	auditEntries, err := s.store.AuditLogs(ctx, 100)
	if err != nil {
		internalError(w, r, err)
		return
	}
	type addonHistoryEntry struct {
		Action string `json:"action"`
		Image  string `json:"image"`
		At     int64  `json:"at"`
	}
	historyFor := func(id string) []addonHistoryEntry {
		items := make([]addonHistoryEntry, 0, 5)
		for _, entry := range auditEntries {
			if entry.Target != id || (entry.Action != "addon.install" && entry.Action != "addon.update") {
				continue
			}
			items = append(items, addonHistoryEntry{Action: strings.TrimPrefix(entry.Action, "addon."), Image: entry.Detail, At: entry.CreatedAt})
			if len(items) == 5 {
				break
			}
		}
		return items
	}

	type addonView struct {
		ID            string               `json:"id"`
		Custom        bool                 `json:"custom"`
		RequiresToken bool                 `json:"requiresToken"`
		Name          string               `json:"name,omitempty"`
		Description   string               `json:"description,omitempty"`
		Image         string               `json:"image"`
		SelectedImage string               `json:"selectedImage,omitempty"`
		Command       string               `json:"command,omitempty"`
		Ports         string               `json:"ports,omitempty"`
		Enabled       bool                 `json:"enabled"`
		HasToken      bool                 `json:"hasToken"`
		Hostname      string               `json:"hostname,omitempty"`
		Runtime       addons.RuntimeStatus `json:"runtime"`
		UpdatedAt     int64                `json:"updatedAt"`
		History       []addonHistoryEntry  `json:"history,omitempty"`
	}
	out := make([]addonView, 0, len(addons.Catalog)+len(savedMap))
	for _, def := range addons.Catalog {
		saved := savedMap[def.ID]
		var cfg addonConfig
		_ = json.Unmarshal([]byte(saved.ConfigJSON), &cfg)
		out = append(out, addonView{
			ID:            def.ID,
			RequiresToken: def.RequiresToken,
			Image:         def.Image,
			SelectedImage: func() string {
				if cfg.Image != "" {
					return cfg.Image
				}
				return def.Image
			}(),
			Enabled:   saved.Enabled,
			HasToken:  saved.HasToken,
			Hostname:  cfg.Hostname,
			Runtime:   statusFn(ctx, prefix, def.ID),
			UpdatedAt: saved.UpdatedAt,
			History:   historyFor(def.ID),
		})
	}
	for id, saved := range savedMap {
		if _, builtIn := addons.Find(id); builtIn || !strings.HasPrefix(id, "custom-") {
			continue
		}
		var cfg addonConfig
		_ = json.Unmarshal([]byte(saved.ConfigJSON), &cfg)
		rt := addons.StatusFor(ctx, prefix, id, cfg.Image)
		if s.addonHooks.Status != nil {
			rt = s.addonHooks.Status(ctx, prefix, id)
		}
		out = append(out, addonView{
			ID:          id,
			Custom:      true,
			Name:        cfg.Name,
			Description: cfg.Description,
			Image:       cfg.Image,
			Command:     cfg.Command,
			Ports:       cfg.Ports,
			Enabled:     saved.Enabled,
			HasToken:    saved.HasToken,
			Runtime:     rt,
			UpdatedAt:   saved.UpdatedAt,
			History:     historyFor(id),
		})
	}
	s.reply(w, r, http.StatusOK, out, nil)
}

func (s *server) createCustomAddonHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name        string `json:"name"`
		Description string `json:"description"`
		Image       string `json:"image"`
		Command     string `json:"command"`
		Ports       string `json:"ports"`
		Token       string `json:"token"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	ctx := r.Context()
	name := strings.TrimSpace(in.Name)
	image := strings.TrimSpace(in.Image)
	fields := map[string]problem.Code{}
	if len(name) < 2 || len(name) > 80 {
		fields["name"] = problem.FormInvalid
	}
	if _, err := addons.LocalPorts(in.Ports); err != nil {
		fields["ports"] = problem.FormInvalid
	}
	if len(image) < 3 || strings.HasPrefix(image, "-") || strings.ContainsAny(image, " \t\n") {
		fields["image"] = problem.FormInvalid
	}
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return
	}

	id := makeCustomAddonID(name)
	sealed := []byte{}
	token := strings.TrimSpace(in.Token)
	if token != "" {
		var err error
		sealed, err = auth.Seal(s.dataDir, "addon:"+id, []byte(token))
		if err != nil {
			internalError(w, r, err)
			return
		}
	}

	cfg := addonConfig{
		Custom:      true,
		Name:        name,
		Description: strings.TrimSpace(in.Description),
		Image:       image,
		Command:     strings.TrimSpace(in.Command),
		Ports:       strings.TrimSpace(in.Ports),
	}
	cfgBytes, _ := json.Marshal(cfg)

	spec := addons.CustomSpec{
		ID:      id,
		Image:   cfg.Image,
		Command: cfg.Command,
		Ports:   cfg.Ports,
		Token:   token,
	}
	startCustom := s.addonHooks.StartCustom
	if startCustom == nil {
		startCustom = addons.StartCustom
	}
	if err := startCustom(ctx, s.mailPrefix(ctx), spec); err != nil {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid})
		return
	}

	saved, err := s.store.SaveServerAddon(ctx, store.ServerAddon{
		ID:          id,
		Enabled:     true,
		TokenSealed: sealed,
		ConfigJSON:  string(cfgBytes),
	}, time.Now())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "addon.custom.create", id, cfg.Image)
	s.reply(w, r, http.StatusCreated, saved, nil)
}

func (s *server) installAddonHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	def, builtIn := addons.Find(id)
	if !builtIn && !strings.HasPrefix(id, "custom-") {
		http.NotFound(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), addonOperationTimeout)
	defer cancel()

	existing, err := s.store.ServerAddon(ctx, id)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		internalError(w, r, err)
		return
	}
	if !builtIn && errors.Is(err, store.ErrNotFound) {
		fieldError(w, "id", problem.NotFound)
		return
	}

	var in struct {
		Token    string `json:"token"`
		Hostname string `json:"hostname"`
		Tag      string `json:"tag"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}

	var cfg addonConfig
	if existing.ConfigJSON != "" {
		_ = json.Unmarshal([]byte(existing.ConfigJSON), &cfg)
	}

	token := strings.TrimSpace(in.Token)
	sealed := existing.TokenSealed
	if token != "" {
		if len(token) < 8 && builtIn && def.RequiresToken {
			fieldError(w, "token", problem.FormInvalid)
			return
		}
		sealed, err = auth.Seal(s.dataDir, "addon:"+id, []byte(token))
		if err != nil {
			internalError(w, r, err)
			return
		}
	} else if len(sealed) > 0 {
		raw, uerr := auth.Unseal(s.dataDir, "addon:"+id, sealed)
		if uerr != nil {
			internalError(w, r, uerr)
			return
		}
		token = string(raw)
	} else if builtIn && def.RequiresToken {
		fieldError(w, "token", problem.FormInvalid)
		return
	}

	if builtIn {
		image, imageErr := addons.ImageWithTag(def.Image, in.Tag)
		if imageErr != nil {
			fieldError(w, "tag", problem.FormInvalid)
			return
		}
		cfg.Image = image
		if h := strings.TrimSpace(in.Hostname); h != "" {
			cfg.Hostname = h
		}
		var startErr error
		if s.addonHooks.Start != nil && image == def.Image {
			startErr = s.addonHooks.Start(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname)
		} else if s.addonHooks.StartWithImage != nil {
			startErr = s.addonHooks.StartWithImage(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname, image)
		} else {
			startErr = addons.StartWithImage(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname, image)
		}
		if startErr != nil {
			log.Printf("addon %s install failed: %v", id, startErr)
			writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.AddonInstallFailed})
			return
		}
	} else {
		startCustom := s.addonHooks.StartCustom
		if startCustom == nil {
			startCustom = addons.StartCustom
		}
		if err := startCustom(ctx, s.mailPrefix(ctx), addons.CustomSpec{
			ID:      id,
			Image:   cfg.Image,
			Command: cfg.Command,
			Ports:   cfg.Ports,
			Token:   token,
		}); err != nil {
			log.Printf("addon %s install failed: %v", id, err)
			writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.AddonInstallFailed})
			return
		}
	}

	cfgBytes, _ := json.Marshal(cfg)
	saved, err := s.store.SaveServerAddon(ctx, store.ServerAddon{
		ID:          id,
		Enabled:     true,
		TokenSealed: sealed,
		ConfigJSON:  string(cfgBytes),
	}, time.Now())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "addon.install", id, cfg.Image)
	s.reply(w, r, http.StatusOK, saved, nil)
}

func (s *server) updateAddonHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	def, builtIn := addons.Find(id)
	if !builtIn && !strings.HasPrefix(id, "custom-") {
		http.NotFound(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), addonOperationTimeout)
	defer cancel()
	existing, err := s.store.ServerAddon(ctx, id)
	if err != nil {
		s.done(w, r, err)
		return
	}
	var token string
	if len(existing.TokenSealed) > 0 {
		raw, uerr := auth.Unseal(s.dataDir, "addon:"+id, existing.TokenSealed)
		if uerr != nil {
			internalError(w, r, uerr)
			return
		}
		token = string(raw)
	} else if builtIn && def.RequiresToken {
		fieldError(w, "token", problem.FormInvalid)
		return
	}

	var cfg addonConfig
	_ = json.Unmarshal([]byte(existing.ConfigJSON), &cfg)
	var in struct {
		Tag string `json:"tag"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}

	selectedImage := cfg.Image
	if builtIn {
		if selectedImage == "" {
			selectedImage = def.Image
		}
		if in.Tag != "" {
			var imageErr error
			selectedImage, imageErr = addons.ImageWithTag(def.Image, in.Tag)
			if imageErr != nil {
				fieldError(w, "tag", problem.FormInvalid)
				return
			}
		}
		var updateErr error
		if s.addonHooks.Update != nil && selectedImage == def.Image {
			updateErr = s.addonHooks.Update(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname)
		} else if s.addonHooks.UpdateWithImage != nil {
			updateErr = s.addonHooks.UpdateWithImage(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname, selectedImage)
		} else {
			updateErr = addons.UpdateWithImage(ctx, s.mailPrefix(ctx), id, token, cfg.Hostname, selectedImage)
		}
		if updateErr != nil {
			log.Printf("addon %s update failed: %v", id, updateErr)
			writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.AddonInstallFailed})
			return
		}
	} else {
		spec := addons.CustomSpec{
			ID:      id,
			Image:   cfg.Image,
			Command: cfg.Command,
			Ports:   cfg.Ports,
			Token:   token,
		}
		if s.addonHooks.StartCustom != nil {
			if err := s.addonHooks.StartCustom(ctx, s.mailPrefix(ctx), spec); err != nil {
				log.Printf("addon %s update failed: %v", id, err)
				writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.AddonInstallFailed})
				return
			}
		} else if err := addons.UpdateCustom(ctx, s.mailPrefix(ctx), spec); err != nil {
			log.Printf("addon %s update failed: %v", id, err)
			writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.AddonInstallFailed})
			return
		}
	}
	saved, err := s.store.SaveServerAddon(ctx, store.ServerAddon{
		ID:          id,
		Enabled:     true,
		TokenSealed: existing.TokenSealed,
		ConfigJSON:  func() string { cfg.Image = selectedImage; b, _ := json.Marshal(cfg); return string(b) }(),
	}, time.Now())
	if err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "addon.update", id, selectedImage)
	s.reply(w, r, http.StatusOK, saved, nil)
}

func (s *server) stopAddonHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	ctx := r.Context()
	if _, builtIn := addons.Find(id); !builtIn {
		if _, err := s.store.ServerAddon(ctx, id); err != nil {
			s.done(w, r, err)
			return
		}
	}
	stopFn := s.addonHooks.Stop
	if stopFn == nil {
		stopFn = addons.StopAny
	}
	_ = stopFn(ctx, s.mailPrefix(ctx), id)
	if existing, err := s.store.ServerAddon(ctx, id); err == nil {
		existing.Enabled = false
		_, _ = s.store.SaveServerAddon(ctx, existing, time.Now())
	}
	s.audit(r, "addon.stop", id, "")
	w.WriteHeader(http.StatusNoContent)
}

func (s *server) removeAddonHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	ctx := r.Context()
	if _, builtIn := addons.Find(id); !builtIn {
		if _, err := s.store.ServerAddon(ctx, id); err != nil {
			s.done(w, r, err)
			return
		}
	}
	rmFn := s.addonHooks.Remove
	if rmFn == nil {
		rmFn = addons.RemoveAny
	}
	_ = rmFn(ctx, s.mailPrefix(ctx), id)
	if err := s.store.DeleteServerAddon(ctx, id); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "addon.remove", id, "")
	w.WriteHeader(http.StatusNoContent)
}

// Only return to a local UI handled by addonUIProxyHandler.
func addonReturnPath(raw string) string {
	if len(raw) > 2048 || strings.ContainsAny(raw, "\\\r\n#") {
		return ""
	}
	u, err := url.ParseRequestURI(raw)
	if err != nil || u.IsAbs() || u.Host != "" || strings.ContainsAny(u.Path, "\\%\r\n") {
		return ""
	}
	for _, segment := range strings.Split(u.Path, "/") {
		if segment == "." || segment == ".." {
			return ""
		}
	}
	for _, base := range []string{"/api/addons/dozzle/ui", "/api/addons/netdata/ui"} {
		if u.Path == base || strings.HasPrefix(u.Path, base+"/") {
			return u.RequestURI()
		}
	}
	return ""
}

func browserNavigation(r *http.Request) bool {
	if r.Method != http.MethodGet || r.Header.Get("X-Requested-With") != "" || r.Header.Get("Authorization") != "" {
		return false
	}
	mode, dest := r.Header.Get("Sec-Fetch-Mode"), r.Header.Get("Sec-Fetch-Dest")
	if (mode != "" && mode != "navigate") || (dest != "" && dest != "document") {
		return false
	}
	// Some browsers and proxies omit Fetch Metadata. Only treat an explicit
	// HTML preference as navigation in that case.
	accept := strings.ToLower(r.Header.Get("Accept"))
	first, _, _ := strings.Cut(accept, ",")
	if !strings.Contains(accept, "text/html") || (mode == "" && dest == "" && strings.TrimSpace(first) != "text/html") {
		return false
	}
	return true
}

func redirectLogin(w http.ResponseWriter, r *http.Request, target string) bool {
	if target == "" {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, "/login?redirect="+url.QueryEscape(target), http.StatusFound)
	return true
}

func redirectAddonLogin(w http.ResponseWriter, r *http.Request) bool {
	if !browserNavigation(r) {
		return false
	}
	target := addonReturnPath(r.URL.RequestURI())
	return redirectLogin(w, r, target)
}

// MCP is a machine endpoint, but browser navigation should land on the login
// screen without exposing its protocol and tool inventory to anonymous users.
func redirectMCPLogin(w http.ResponseWriter, r *http.Request) bool {
	if !browserNavigation(r) || r.URL.Path != "/mcp" {
		return false
	}
	return redirectLogin(w, r, r.URL.RequestURI())
}

func (s *server) addonUIProxyHandler(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var targetRaw string
	stripPrefix := ""
	switch id {
	case "dozzle":
		targetRaw = "http://127.0.0.1:8888"
	case "netdata":
		targetRaw = "http://127.0.0.1:19999"
		stripPrefix = "/api/addons/netdata/ui"
	default:
		http.NotFound(w, r)
		return
	}
	target, err := url.Parse(targetRaw)
	if err != nil {
		internalError(w, r, err)
		return
	}
	proxy := addonProxy(target, id)
	if id == "dozzle" && r.URL.Path == "/api/addons/dozzle/ui" {
		r2 := r.Clone(r.Context())
		r2.URL.Path = "/api/addons/dozzle/ui/"
		r2.URL.RawPath = ""
		proxy.ServeHTTP(w, r2)
		return
	}
	if stripPrefix != "" {
		if r.URL.Path == stripPrefix {
			r2 := r.Clone(r.Context())
			r2.URL.Path = stripPrefix + "/"
			r2.URL.RawPath = ""
			http.StripPrefix(stripPrefix, proxy).ServeHTTP(w, r2)
			return
		}
		http.StripPrefix(stripPrefix, proxy).ServeHTTP(w, r)
		return
	}
	proxy.ServeHTTP(w, r)
}

func addonProxy(target *url.URL, id string) *httputil.ReverseProxy {
	proxy := httputil.NewSingleHostReverseProxy(target)
	direct := proxy.Director
	proxy.Director = func(req *http.Request) {
		direct(req)
		req.Header.Del("Authorization")
		cookies := req.Cookies()
		req.Header.Del("Cookie")
		for _, cookie := range cookies {
			if !strings.HasPrefix(strings.ToLower(cookie.Name), "surn_") {
				req.AddCookie(cookie)
			}
		}
	}

	proxy.ModifyResponse = func(resp *http.Response) error {
		cookies := resp.Header.Values("Set-Cookie")
		resp.Header.Del("Set-Cookie")
		for _, raw := range cookies {
			if cookie, err := http.ParseSetCookie(raw); err == nil && !strings.HasPrefix(strings.ToLower(cookie.Name), "surn_") {
				resp.Header.Add("Set-Cookie", raw)
			}
		}
		if loc := resp.Header.Get("Location"); loc == "/api/addons/"+id+"/ui/" {
			resp.Header.Set("Location", "/api/addons/"+id+"/ui")
		}
		return nil
	}
	return proxy
}
