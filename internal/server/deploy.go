package server

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"surn/internal/problem"
	"surn/internal/store"
)

type readinessCheck struct {
	Code   string `json:"code"`
	Status string `json:"status"`
}

func (s *server) appHealth(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	supported, healthy, status, checkedAt, err := s.deploys.Health(ctx, pathID(r))
	s.reply(w, r, http.StatusOK, map[string]any{
		"supported":  supported,
		"healthy":    healthy,
		"status":     status,
		"checkedAt":  checkedAt.Unix(),
		"probeError": err != nil,
	}, nil)
}

func (s *server) appReadiness(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	a, err := s.store.App(ctx, pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	checks := []readinessCheck{}
	clean, fields := a.App.Clean()
	status := "ready"
	for field := range fields {
		if field != "port" && field != "domain" {
			status = "error"
			break
		}
	}
	checks = append(checks, readinessCheck{Code: "source", Status: status})
	if _, invalid := fields["port"]; !invalid && clean.Port > 0 && clean.Port <= 65535 {
		status = "ready"
	} else {
		status = "error"
	}
	checks = append(checks, readinessCheck{Code: "port", Status: status})
	status = "ready"
	if _, invalid := fields["domain"]; invalid {
		status = "error"
	} else if a.Domain == "" {
		status = "warning"
	}
	checks = append(checks, readinessCheck{Code: "domain", Status: status})
	if a.ServerID == 0 {
		status = "error"
		if s.deploys.Ready(ctx) {
			status = "ready"
		}
	} else {
		status = "error"
		if remote, remoteErr := s.store.RemoteServer(ctx, a.ServerID); remoteErr == nil && remote.Reachable {
			status = "ready"
		}
	}
	checks = append(checks, readinessCheck{Code: "runtime", Status: status})
	volumes, err := s.store.Volumes(ctx, a.ID)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	status = "info"
	if len(volumes) > 0 {
		status = "ready"
	}
	checks = append(checks, readinessCheck{Code: "storage", Status: status})
	vars, err := s.store.AppVariables(ctx, a.ID)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	status = "info"
	if len(vars) > 0 {
		status = "ready"
	}
	checks = append(checks, readinessCheck{Code: "variables", Status: status})
	s.reply(w, r, http.StatusOK, map[string]any{"checks": checks}, nil)
}

// appView is an app as the panel shows it.
type appView struct {
	store.App
	Domains  []store.Domain `json:"domains,omitempty"`
	Links    []string       `json:"links,omitempty"`
	Live     string         `json:"live"`     // none, running, stopped, or unknown without Docker
	Latest   store.Status   `json:"latest"`   // of the newest deployment, or empty
	URL      string         `json:"url"`      // where visitors find it, or empty
	Internal string         `json:"internal"` // where the other apps of the project find it
}

func (s *server) viewApps(ctx context.Context, apps []store.App) []appView {
	views := make([]appView, len(apps))
	var running map[int64]bool
	var err error
	for i, a := range apps {
		views[i] = appView{App: a, Live: "none", Latest: a.Latest, URL: s.deploys.URL(a.Domain), Internal: a.Alias()}
		if a.Live == 0 {
			continue
		}
		if running == nil && err == nil { // Docker is asked once, and only if it matters
			running, err = s.deploys.Running(ctx)
		}
		switch {
		case err != nil:
			views[i].Live = "unknown"
		case running[a.Live]:
			views[i].Live = "running"
		default:
			views[i].Live = "stopped"
		}
	}
	return views
}

func (s *server) apps(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Apps(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, s.viewApps(r.Context(), list), err)
}

func (s *server) app(w http.ResponseWriter, r *http.Request) {
	a, err := s.store.App(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	view := s.viewApps(r.Context(), []store.App{a})[0]
	view.Domains, err = s.store.Domains(r.Context(), a.ID)
	for _, d := range view.Domains {
		view.Links = append(view.Links, s.deploys.DomainURL(d)+d.Path)
	}
	if len(view.Links) > 0 {
		view.URL = view.Links[0]
	}
	s.reply(w, r, http.StatusOK, view, err)
}

// finishing lets a change to Docker end even when the browser does not wait for it.
func finishing(r *http.Request) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(r.Context()), time.Minute)
}

func (s *server) updateApp(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := finishing(r)
	defer cancel()
	id := pathID(r)
	before, err := s.store.App(ctx, id)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	in, _, _, ok := s.readAppPayload(w, r, &before)
	if !ok {
		return
	}
	err = s.store.UpdateApp(ctx, id, in)
	if err == nil && before.Live != 0 && before.Domain != in.Domain {
		err = s.deploys.Sync(ctx)
	}
	if err == nil {
		s.audit(r, "app.update", strconv.FormatInt(id, 10), in.Name)
	}
	s.done(w, r, err)
}

func (s *server) deleteApp(w http.ResponseWriter, r *http.Request) {
	var in struct{ Password string }
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	id := pathID(r)
	ctx, cancel := finishing(r)
	defer cancel()
	err := s.deploys.RemoveApp(ctx, id)
	if err == nil {
		s.audit(r, "app.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) stopApp(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := finishing(r)
	defer cancel()
	err := s.deploys.Stop(ctx, pathID(r))
	if err == nil {
		if a, e := s.store.App(ctx, pathID(r)); e == nil {
			s.store.Notify(ctx, "stop", a.Alias())
		}
	}
	s.done(w, r, err)
}

func (s *server) startApp(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := finishing(r)
	defer cancel()
	err := s.deploys.Resume(ctx, pathID(r))
	if err == nil {
		if a, e := s.store.App(ctx, pathID(r)); e == nil {
			s.store.Notify(ctx, "start", a.Alias())
		}
	}
	s.done(w, r, err)
}

func (s *server) appLog(w http.ResponseWriter, r *http.Request) {
	text, err := s.deploys.AppLog(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, map[string]string{"log": text}, err)
}

func (s *server) deployments(w http.ResponseWriter, r *http.Request) {
	if _, err := s.store.App(r.Context(), pathID(r)); err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	list, err := s.store.Deployments(r.Context(), pathID(r))
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) deploy(w http.ResponseWriter, r *http.Request) {
	d, err := s.deploys.Deploy(r.Context(), pathID(r))
	s.reply(w, r, http.StatusCreated, d, err)
}

func (s *server) rollback(w http.ResponseWriter, r *http.Request) {
	var in struct {
		DeploymentID int64 `json:"deploymentId"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if in.DeploymentID <= 0 {
		fieldError(w, "deploymentId", problem.FormInvalid)
		return
	}
	d, err := s.deploys.Rollback(r.Context(), pathID(r), in.DeploymentID)
	if err == nil {
		s.audit(r, "deploy.rollback", strconv.FormatInt(pathID(r), 10), strconv.FormatInt(in.DeploymentID, 10))
	}
	s.reply(w, r, http.StatusCreated, d, err)
}

func (s *server) recentDeployments(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.RecentDeployments(r.Context(), 5)
	s.reply(w, r, http.StatusOK, list, err)
}

// machine is the server that the panel runs on, the only one for now.
func (s *server) machine(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"docker": s.deploys.Ready(r.Context())})
}

type deploymentView struct {
	Deployment store.Deployment `json:"deployment"`
	Log        string           `json:"log"`  // the part that starts at ?from=
	Next       int64            `json:"next"` // where the next part starts
}

// deployment reads the state before the log. So once it is finished and the log part
// is empty, the panel has everything.
func (s *server) deployment(w http.ResponseWriter, r *http.Request) {
	d, err := s.store.Deployment(r.Context(), pathID(r))
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	from, _ := strconv.ParseInt(r.URL.Query().Get("from"), 10, 64)
	text, next, err := s.deploys.Log(d.ID, from)
	s.reply(w, r, http.StatusOK, deploymentView{d, text, next}, err)
}

func (s *server) cancelDeployment(w http.ResponseWriter, r *http.Request) {
	s.done(w, r, s.deploys.Cancel(r.Context(), pathID(r)))
}
