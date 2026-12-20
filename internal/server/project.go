package server

import (
	"errors"
	"log"
	"net/http"
	"strconv"

	"surn/internal/deployer"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) projectRoutes(mux *http.ServeMux) {
	for pattern, handler := range map[string]http.HandlerFunc{
		"GET /api/monitoring/resources":              s.resources,
		"GET /api/monitoring/logs":                   s.monitorLogs,
		"GET /api/terminal":                          s.targets,
		"GET /api/settings/general":                  s.generalSettings,
		"PUT /api/settings/general":                  s.updateGeneralSettings,
		"POST /api/settings/general/detect":          s.detectGeneralIPs,
		"GET /api/settings/advanced":                 s.advancedSettings,
		"PUT /api/settings/advanced":                 s.updateAdvancedSettings,
		"GET /api/settings/updates":                  s.updateSettings,
		"PUT /api/settings/updates":                  s.saveUpdateSettings,
		"POST /api/settings/updates/check":           s.checkUpdates,
		"GET /api/settings/scanning":                 s.scanningSettings,
		"PUT /api/settings/scanning":                 s.saveScanningSettings,
		"GET /api/settings/authentication":           s.authSettings,
		"PUT /api/settings/authentication":           s.saveAuthSettings,
		"PUT /api/settings/authentication/{provider}":        s.saveOAuthProvider,
		"GET /api/settings/authentication/{provider}/secret": s.oauthProviderSecret,
		"GET /api/settings/email":                            s.emailSettingsHandler,
		"PUT /api/settings/email":                            s.saveEmailSettingsHandler,
		"POST /api/settings/email/servers":                   s.createSMTPServerHandler,
		"PUT /api/settings/email/servers/{id}":               s.renameSMTPServerHandler,
		"GET /api/settings/email/secret":                     s.emailSecretHandler,
		"POST /api/settings/email/test":                      s.sendTestEmailHandler,
		"GET /api/settings/backup":                           s.backupSettingsHandler,
		"PUT /api/settings/backup":                           s.saveBackupSettingsHandler,
		"POST /api/settings/backup/run":                      s.runBackupNowHandler,
		"PUT /api/settings/backup/s3":                        s.saveBackupS3Handler,
		"POST /api/settings/backup/s3/validate":              s.validateBackupS3Handler,
		"GET /api/settings/backup/s3/secret":                 s.backupS3SecretHandler,
		"GET /api/settings/backup/executions":                s.backupExecutionsHandler,
		"GET /api/settings/backup/executions/{id}/download":  s.downloadBackupHandler,
		"DELETE /api/settings/backup/executions/{id}":        s.deleteBackupExecutionHandler,
		"POST /api/settings/backup/executions/clean-failed":  s.cleanFailedBackupsHandler,
		"POST /api/settings/backup/executions/clean-deleted": s.cleanDeletedBackupsHandler,
		"GET /api/sessions":                          s.sessionsList,
		"DELETE /api/sessions/{sid}":                 s.revokeSession,
		"POST /api/sessions/revoke-others":           s.revokeOtherSessions,
		"GET /api/audit":                             s.auditLogs,
		"GET /api/ssh-keys":                          s.sshKeys,
		"POST /api/ssh-keys":                         s.createSSHKey,
		"DELETE /api/ssh-keys/{id}":                  s.deleteSSHKey,
		"GET /api/variables/global":                  s.globalVariables,
		"PUT /api/variables/global":                  s.setGlobalVariables,
		"GET /api/variables/global/{name}":           s.globalVariable,
		"DELETE /api/variables/global/{name}":        s.deleteGlobalVariable,
		"GET /api/projects/{id}/variables":           s.projectVariables,
		"PUT /api/projects/{id}/variables":           s.setProjectVariables,
		"GET /api/projects/{id}/variables/{name}":    s.projectVariable,
		"DELETE /api/projects/{id}/variables/{name}": s.deleteProjectVariable,
		"GET /api/notifications/history":             s.history,
		"POST /api/notifications/history/{id}/retry": s.retryNotification,
		"GET /api/notifications/{channel}":           s.notifications,
		"PUT /api/notifications/{channel}":           s.notifications,
		"POST /api/notifications/{channel}/test":     s.notifications,
		"GET /api/projects":                          s.projects,
		"POST /api/projects":                         s.createProject,
		"PUT /api/projects/{id}":                     s.updateProject,
		"DELETE /api/projects/{id}":                  s.deleteProject,
		"POST /api/projects/{id}/environments":       s.createEnvironment,
		"PUT /api/environments/{id}":                 s.renameEnvironment,
		"DELETE /api/environments/{id}":              s.deleteEnvironment,
		"GET /api/environments/{id}/apps":            s.apps,
		"POST /api/environments/{id}/apps":           s.createApp,
		"PUT /api/apps/{id}":                         s.updateApp,
		"DELETE /api/apps/{id}":                      s.deleteApp,
		"GET /api/apps/{id}":                         s.app,
		"PUT /api/apps/{id}/domains":                 s.setDomains,
		"GET /api/apps/{id}/dns":                     s.dns,
		"GET /api/apps/{id}/volumes":                 s.volumes,
		"POST /api/apps/{id}/volumes":                s.addVolume,
		"DELETE /api/apps/{id}/volumes/{volId}":      s.deleteVolume,
		"PUT /api/apps/{id}/health":                  s.updateHealth,
		"PUT /api/apps/{id}/limits":                  s.updateLimits,
		"GET /api/apps/{id}/terminal":                s.appTerminal,
		"GET /api/apps/{id}/usage":                   s.appUsage,
		"GET /api/apps/{id}/files":                   s.appFiles,
		"GET /api/apps/{id}/files/download":          s.downloadAppFile,
		"GET /api/apps/{id}/logs":                    s.appLog,
		"POST /api/apps/{id}/stop":                   s.stopApp,
		"POST /api/apps/{id}/start":                  s.startApp,
		"GET /api/apps/{id}/deployments":             s.deployments,
		"POST /api/apps/{id}/deployments":            s.deploy,
		"POST /api/apps/{id}/rollback":               s.rollback,
		"GET /api/apps/{id}/webhook":                 s.webhook,
		"PUT /api/apps/{id}/webhook":                 s.updateWebhook,
		"GET /api/apps/{id}/webhook/secret":          s.webhookSecret,
		"POST /api/apps/{id}/webhook/rotate":         s.rotateWebhook,
		"GET /api/apps/{id}/variables":               s.variables,
		"PUT /api/apps/{id}/variables":               s.setVariables,
		"GET /api/apps/{id}/variables-config":        s.variablesConfig,
		"PUT /api/apps/{id}/variables-config":        s.setVariablesConfig,
		"GET /api/apps/{id}/variables-export":        s.variablesExport,
		"PUT /api/apps/{id}/variables-replace":       s.replaceVariables,
		"GET /api/apps/{id}/variables/{name}":        s.variable,
		"DELETE /api/apps/{id}/variables/{name}":     s.deleteVariable,
		"GET /api/deployments":                       s.recentDeployments,
		"GET /api/server":                            s.machine,
		"GET /api/deployments/{id}":                  s.deployment,
		"POST /api/deployments/{id}/cancel":          s.cancelDeployment,
	} {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if _, ok := s.session(w, r); ok {
				handler(w, r)
			}
		})
	}
}

func (s *server) projects(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.Projects(r.Context())
	s.reply(w, r, http.StatusOK, list, err)
}

type projectForm struct{ Name, Description string }

// readProject answers the request and returns false when the form has a mistake.
func (s *server) readProject(w http.ResponseWriter, r *http.Request) (in projectForm, ok bool) {
	if !s.readJSON(w, r, &in) {
		return in, false
	}
	var wrong problem.Code
	if in.Name, wrong = project.CleanName(in.Name); wrong != "" {
		fieldError(w, "name", wrong)
		return in, false
	}
	if in.Description, wrong = project.CleanDescription(in.Description); wrong != "" {
		fieldError(w, "description", wrong)
		return in, false
	}
	return in, true
}

func (s *server) createProject(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readProject(w, r); ok {
		p, err := s.store.CreateProject(r.Context(), in.Name, in.Description)
		s.reply(w, r, http.StatusCreated, p, err)
	}
}

func (s *server) updateProject(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readProject(w, r); ok {
		s.done(w, r, s.store.UpdateProject(r.Context(), pathID(r), in.Name, in.Description))
	}
}

func (s *server) deleteProject(w http.ResponseWriter, r *http.Request) {
	var in struct{ Password string }
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	id := pathID(r)
	err := s.store.DeleteProject(r.Context(), id)
	if err == nil {
		s.audit(r, "project.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) readEnvironment(w http.ResponseWriter, r *http.Request) (name string, ok bool) {
	var in struct{ Name string }
	if !s.readJSON(w, r, &in) {
		return "", false
	}
	name, wrong := project.CleanSlug(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return "", false
	}
	return name, true
}

func (s *server) createEnvironment(w http.ResponseWriter, r *http.Request) {
	if name, ok := s.readEnvironment(w, r); ok {
		e, err := s.store.CreateEnvironment(r.Context(), pathID(r), name)
		s.reply(w, r, http.StatusCreated, e, err)
	}
}

func (s *server) renameEnvironment(w http.ResponseWriter, r *http.Request) {
	if name, ok := s.readEnvironment(w, r); ok {
		s.done(w, r, s.store.RenameEnvironment(r.Context(), pathID(r), name))
	}
}

func (s *server) deleteEnvironment(w http.ResponseWriter, r *http.Request) {
	var in struct{ Password string }
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	id := pathID(r)
	err := s.store.DeleteEnvironment(r.Context(), id)
	if err == nil {
		s.audit(r, "environment.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) readAppWithSSH(w http.ResponseWriter, r *http.Request, fallbackSSHKeyID int64) (a project.App, ok bool) {
	var raw struct {
		Name        string `json:"name"`
		Repo        string `json:"repo"`
		Description string `json:"description"`
		Branch      string `json:"branch"`
		Domain      string `json:"domain"`
		Port        int    `json:"port"`
		SSHKeyID    *int64 `json:"sshKeyId"`
	}
	if !s.readJSON(w, r, &raw) {
		return a, false
	}
	sshID := fallbackSSHKeyID
	if raw.SSHKeyID != nil {
		sshID = *raw.SSHKeyID
	}
	a = project.App{
		Name:        raw.Name,
		Repo:        raw.Repo,
		Description: raw.Description,
		Branch:      raw.Branch,
		Domain:      raw.Domain,
		Port:        raw.Port,
		SSHKeyID:    sshID,
	}
	if a.SSHKeyID > 0 {
		if _, err := s.store.SSHKey(r.Context(), a.SSHKeyID); err != nil {
			fieldError(w, "sshKeyId", problem.SSHKeyInvalid)
			return a, false
		}
	}
	a, fields := a.Clean()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return a, false
	}
	return a, true
}

func (s *server) createApp(w http.ResponseWriter, r *http.Request) {
	if in, ok := s.readAppWithSSH(w, r, 0); ok {
		a, err := s.store.CreateApp(r.Context(), pathID(r), in)
		if err == nil {
			s.audit(r, "app.create", strconv.FormatInt(a.ID, 10), a.Name)
		}
		s.reply(w, r, http.StatusCreated, s.viewApps(r.Context(), []store.App{a})[0], err)
	}
}

// pathID returns 0 for anything that is not a number, which no row has.
func pathID(r *http.Request) int64 {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	return id
}

func (s *server) done(w http.ResponseWriter, r *http.Request, err error) {
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// reply sends v, or says what went wrong in the store.
func (s *server) reply(w http.ResponseWriter, r *http.Request, status int, v any, err error) {
	switch {
	case err == nil:
		writeJSON(w, status, v)
	case errors.Is(err, store.ErrNotFound):
		writeError(w, http.StatusNotFound, problem.NotFound)
	case errors.Is(err, store.ErrNameTaken):
		fieldError(w, "name", problem.NameTaken)
	case errors.Is(err, store.ErrDomainTaken):
		fieldError(w, "domain", problem.DomainTaken)
	case errors.Is(err, store.ErrNotEmpty):
		writeError(w, http.StatusConflict, problem.NotEmpty)
	case errors.Is(err, store.ErrLastEnvironment):
		writeError(w, http.StatusConflict, problem.LastEnvironment)
	case errors.Is(err, store.ErrMountPathTaken):
		fieldError(w, "mountPath", problem.MountPathTaken)
	case errors.Is(err, store.ErrSSHKeyInUse):
		writeError(w, http.StatusConflict, problem.SSHKeyInUse)
	default:
		code, known := deployer.ProblemOf(err)
		switch {
		case !known:
			internalError(w, r, err)
		case code == problem.NotDeployed || code == problem.DeploymentNotActive || code == problem.CannotRollback:
			writeError(w, http.StatusConflict, code)
		default:
			log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
			writeError(w, http.StatusServiceUnavailable, code)
		}
	}
}
