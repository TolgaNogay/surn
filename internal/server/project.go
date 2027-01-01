package server

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"golang.org/x/crypto/bcrypt"

	"surn/internal/catalog"
	"surn/internal/deployer"
	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) projectRoutes(mux *http.ServeMux) {
	for pattern, handler := range map[string]http.HandlerFunc{
		"GET /api/feedback":                                  s.feedbackList,
		"POST /api/feedback":                                 s.createFeedback,
		"POST /api/migrations/scan":                          s.scanMigrationSource,
		"GET /api/monitoring/resources":                      s.resources,
		"GET /api/monitoring/analytics":                      s.analytics,
		"GET /api/monitoring/traffic":                        s.monitorTraffic,
		"GET /api/monitoring/logs":                           s.monitorLogs,
		"GET /api/terminal":                                  s.targets,
		"GET /api/settings/general":                          s.generalSettings,
		"PUT /api/settings/general":                          s.updateGeneralSettings,
		"POST /api/settings/general/detect":                  s.detectGeneralIPs,
		"GET /api/settings/advanced":                         s.advancedSettings,
		"PUT /api/settings/advanced":                         s.updateAdvancedSettings,
		"GET /api/settings/updates":                          s.updateSettings,
		"GET /api/updates":                                   s.updateNotice,
		"GET /api/updates/{release}":                         s.releaseDetails,
		"GET /api/update-job":                                s.updateJobStatus,
		"POST /api/update-job":                               s.startUpdateJob,
		"DELETE /api/update-job":                             s.cancelUpdateJob,
		"PUT /api/settings/updates":                          s.saveUpdateSettings,
		"POST /api/settings/updates/check":                   s.checkUpdates,
		"GET /api/settings/scanning":                         s.scanningSettings,
		"PUT /api/settings/scanning":                         s.saveScanningSettings,
		"GET /api/settings/authentication":                   s.authSettings,
		"PUT /api/settings/authentication":                   s.saveAuthSettings,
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
		"POST /api/settings/backup/s3/from-integration/{id}": s.applyStorageToBackupHandler,
		"GET /api/settings/backup/s3/secret":                 s.backupS3SecretHandler,
		"GET /api/settings/backup/executions":                s.backupExecutionsHandler,
		"GET /api/settings/backup/executions/{id}/download":  s.downloadBackupHandler,
		"DELETE /api/settings/backup/executions/{id}":        s.deleteBackupExecutionHandler,
		"POST /api/settings/backup/executions/clean-failed":  s.cleanFailedBackupsHandler,
		"POST /api/settings/backup/executions/clean-deleted": s.cleanDeletedBackupsHandler,
		"GET /api/settings/backup/full":                      s.fullBackupsHandler,
		"POST /api/settings/backup/full/run":                 s.runFullBackupHandler,
		"POST /api/settings/backup/full/inspect":             s.inspectUploadedFullBackupHandler,
		"POST /api/settings/backup/full/restore-upload":      s.restoreUploadedFullBackupHandler,
		"GET /api/settings/backup/full/{id}/download":        s.downloadFullBackupHandler,
		"GET /api/settings/backup/full/{id}/inspect":         s.inspectFullBackupHandler,
		"POST /api/settings/backup/full/{id}/restore":        s.restoreFullBackupHandler,
		"DELETE /api/settings/backup/full/{id}":              s.deleteFullBackupHandler,
		"GET /api/servers":                                   s.serverSettingsHandler,
		"PUT /api/servers":                                   s.saveServerSettingsHandler,
		"GET /api/servers/address":                           s.serverAddressHandler,
		"POST /api/servers/validate":                         s.validateServerHandler,
		"POST /api/servers/details":                          s.serverDetailsHandler,
		"GET /api/servers/nodes":                             s.serverNodesHandler,
		"POST /api/servers/nodes":                            s.createServerNodeHandler,
		"PUT /api/servers/nodes/{id}":                        s.updateServerNodeHandler,
		"DELETE /api/servers/nodes/{id}":                     s.deleteServerNodeHandler,
		"GET /api/servers/nodes/{id}/address":                s.serverNodeAddressHandler,
		"POST /api/servers/nodes/{id}/validate":              s.validateServerNodeHandler,
		"GET /api/sessions":                                  s.sessionsList,
		"DELETE /api/sessions/{sid}":                         s.revokeSession,
		"POST /api/sessions/revoke-others":                   s.revokeOtherSessions,
		"GET /api/audit":                                     s.auditLogs,
		"GET /api/team":                                      s.teamOverviewHandler,
		"PUT /api/team":                                      s.saveTeamHandler,
		"GET /api/team/avatar":                               s.teamAvatarHandler,
		"PUT /api/team/avatar":                               s.setTeamAvatarHandler,
		"DELETE /api/team/avatar":                            s.deleteTeamAvatarHandler,
		"POST /api/team/invites":                             s.createTeamInviteHandler,
		"DELETE /api/team/invites/{id}":                      s.deleteTeamInviteHandler,
		"PUT /api/team/members/{id}":                         s.updateTeamMemberHandler,
		"DELETE /api/team/members/{id}":                      s.deleteTeamMemberHandler,
		"GET /api/ssh-keys":                                  s.sshKeys,
		"POST /api/ssh-keys":                                 s.createSSHKey,
		"DELETE /api/ssh-keys/{id}":                          s.deleteSSHKey,
		"GET /api/api-keys":                                  s.apiKeysHandler,
		"POST /api/api-keys":                                 s.createAPIKeyHandler,
		"DELETE /api/api-keys/{id}":                          s.deleteAPIKeyHandler,
		"GET /api/integrations/git/{provider}":               s.gitConnection,
		"POST /api/integrations/git/{provider}":              s.gitConnection,
		"DELETE /api/integrations/git/{provider}":            s.gitConnection,
		"GET /api/integrations/github":                       s.githubIntegrationsHandler,
		"GET /api/integrations/github/oauth/start":           s.githubOAuthStartHandler,
		"GET /api/integrations/github/oauth/callback":        s.githubOAuthCallbackHandler,
		"POST /api/integrations/github/manifest/prepare":     s.githubManifestPrepareHandler,
		"GET /api/integrations/github/manifest/callback":     s.githubManifestCallbackHandler,
		"POST /api/integrations/github":                      s.createGitHubIntegrationHandler,
		"PUT /api/integrations/github/{id}":                  s.updateGitHubIntegrationHandler,
		"DELETE /api/integrations/github/{id}":               s.deleteGitHubIntegrationHandler,
		"POST /api/integrations/github/{id}/test":            s.testGitHubIntegrationHandler,
		"GET /api/integrations/github/{id}/repos":            s.githubReposHandler,
		"GET /api/integrations/storage":                      s.storageIntegrationsHandler,
		"POST /api/integrations/storage":                     s.createStorageIntegrationHandler,
		"PUT /api/integrations/storage/{id}":                 s.updateStorageIntegrationHandler,
		"POST /api/integrations/storage/{id}/validate":       s.validateStorageIntegrationHandler,
		"DELETE /api/integrations/storage/{id}":              s.deleteStorageIntegrationHandler,
		"GET /api/integrations/cloudflare":                   s.cloudflareIntegrationsHandler,
		"POST /api/integrations/cloudflare":                  s.createCloudflareIntegrationHandler,
		"POST /api/integrations/cloudflare/{id}/test":        s.testCloudflareIntegrationHandler,
		"DELETE /api/integrations/cloudflare/{id}":           s.deleteCloudflareIntegrationHandler,
		"GET /api/mail/status":                               s.mailStatusHandler,
		"GET /api/mail":                                      s.mailOverviewHandler,
		"POST /api/mail/enable":                              s.enableMailHandler,
		"POST /api/mail/disable":                             s.disableMailHandler,
		"POST /api/mail/domains":                             s.createMailDomainHandler,
		"POST /api/mail/domains/{id}/verify":                 s.verifyMailDomainHandler,
		"POST /api/mail/domains/{id}/cloudflare":             s.syncMailDomainCloudflareHandler,
		"DELETE /api/mail/domains/{id}":                      s.deleteMailDomainHandler,
		"POST /api/mail/mailboxes":                           s.createMailMailboxHandler,
		"PUT /api/mail/mailboxes/{id}":                       s.updateMailMailboxHandler,
		"DELETE /api/mail/mailboxes/{id}":                    s.deleteMailMailboxHandler,
		"POST /api/mail/sync":                                s.syncMailHandler,
		"GET /api/containers":                                s.containersHandler,
		"POST /api/containers/{id}/{action}":                 s.containerActionHandler,
		"GET /api/containers/{id}/logs":                      s.containerLogsHandler,
		"GET /api/addons":                                    s.addonsHandler,
		"POST /api/addons/custom":                            s.createCustomAddonHandler,
		"POST /api/addons/{id}/install":                      s.installAddonHandler,
		"POST /api/addons/{id}/update":                       s.updateAddonHandler,
		"POST /api/addons/{id}/stop":                         s.stopAddonHandler,
		"DELETE /api/addons/{id}":                            s.removeAddonHandler,
		"GET /api/addons/{id}/ui":                            s.addonUIProxyHandler,
		"GET /api/addons/{id}/ui/{rest...}":                  s.addonUIProxyHandler,
		"GET /api/tags":                                      s.tagsOverviewHandler,
		"POST /api/tags":                                     s.createTagHandler,
		"PUT /api/tags/{id}":                                 s.updateTagHandler,
		"PUT /api/tags/{id}/resources":                       s.setTagResourcesHandler,
		"DELETE /api/tags/{id}":                              s.deleteTagHandler,
		"GET /api/variables/global":                          s.globalVariables,
		"PUT /api/variables/global":                          s.setGlobalVariables,
		"GET /api/variables/global/{name}":                   s.globalVariable,
		"DELETE /api/variables/global/{name}":                s.deleteGlobalVariable,
		"GET /api/projects/{id}/variables":                   s.projectVariables,
		"PUT /api/projects/{id}/variables":                   s.setProjectVariables,
		"GET /api/projects/{id}/variables/{name}":            s.projectVariable,
		"DELETE /api/projects/{id}/variables/{name}":         s.deleteProjectVariable,
		"GET /api/notifications/history":                     s.history,
		"POST /api/notifications/history/{id}/retry":         s.retryNotification,
		"GET /api/notifications/{channel}":                   s.notifications,
		"PUT /api/notifications/{channel}":                   s.notifications,
		"POST /api/notifications/{channel}/test":             s.notifications,
		"GET /api/projects":                                  s.projects,
		"POST /api/projects":                                 s.createProject,
		"PUT /api/projects/{id}":                             s.updateProject,
		"DELETE /api/projects/{id}":                          s.deleteProject,
		"GET /api/projects/{id}/icon":                        s.projectIcon,
		"PUT /api/projects/{id}/icon":                        s.setProjectIcon,
		"DELETE /api/projects/{id}/icon":                     s.deleteProjectIcon,
		"POST /api/projects/{id}/environments":               s.createEnvironment,
		"PUT /api/environments/{id}":                         s.renameEnvironment,
		"DELETE /api/environments/{id}":                      s.deleteEnvironment,
		"GET /api/resources/catalog":                         s.resourceCatalog,
		"GET /api/environments/{id}/apps":                    s.apps,
		"POST /api/environments/{id}/apps":                   s.createApp,
		"PUT /api/apps/{id}":                                 s.updateApp,
		"DELETE /api/apps/{id}":                              s.deleteApp,
		"GET /api/apps/{id}":                                 s.app,
		"PUT /api/apps/{id}/domains":                         s.setDomains,
		"GET /api/apps/{id}/dns":                             s.dns,
		"GET /api/apps/{id}/dns/check":                       s.checkDomainDNS,
		"GET /api/apps/{id}/volumes":                         s.volumes,
		"GET /api/apps/{id}/backups":                         s.appBackups,
		"GET /api/apps/{id}/tasks":                           s.appTasks,
		"GET /api/apps/{id}/tags":                            s.appTags,
		"PUT /api/apps/{id}/tags":                            s.setAppTags,
		"POST /api/apps/{id}/tasks":                          s.saveAppTask,
		"PUT /api/apps/{id}/tasks/{taskId}":                  s.saveAppTask,
		"DELETE /api/apps/{id}/tasks/{taskId}":               s.deleteAppTask,
		"POST /api/apps/{id}/tasks/{taskId}/run":             s.runAppTask,
		"POST /api/apps/{id}/backups":                        s.createAppBackup,
		"POST /api/apps/{id}/backups/{backupId}/verify":      s.verifyAppBackup,
		"GET /api/apps/{id}/backups/{backupId}/download":     s.downloadAppBackup,
		"POST /api/apps/{id}/backups/{backupId}/restore":     s.restoreAppBackup,
		"DELETE /api/apps/{id}/backups/{backupId}":           s.deleteAppBackup,
		"POST /api/apps/{id}/volumes":                        s.addVolume,
		"DELETE /api/apps/{id}/volumes/{volId}":              s.deleteVolume,
		"PUT /api/apps/{id}/health":                          s.updateHealth,
		"PUT /api/apps/{id}/limits":                          s.updateLimits,
		"GET /api/apps/{id}/terminal":                        s.appTerminal,
		"GET /api/apps/{id}/usage":                           s.appUsage,
		"GET /api/apps/{id}/files":                           s.appFiles,
		"GET /api/apps/{id}/files/download":                  s.downloadAppFile,
		"GET /api/apps/{id}/logs":                            s.appLog,
		"POST /api/apps/{id}/stop":                           s.stopApp,
		"POST /api/apps/{id}/start":                          s.startApp,
		"GET /api/apps/{id}/deployments":                     s.deployments,
		"GET /api/apps/{id}/readiness":                       s.appReadiness,
		"GET /api/apps/{id}/health":                          s.appHealth,
		"POST /api/apps/{id}/deployments":                    s.deploy,
		"POST /api/apps/{id}/rollback":                       s.rollback,
		"GET /api/apps/{id}/webhook":                         s.webhook,
		"PUT /api/apps/{id}/webhook":                         s.updateWebhook,
		"GET /api/apps/{id}/webhook/secret":                  s.webhookSecret,
		"POST /api/apps/{id}/webhook/rotate":                 s.rotateWebhook,
		"GET /api/apps/{id}/variables":                       s.variables,
		"PUT /api/apps/{id}/variables":                       s.setVariables,
		"GET /api/apps/{id}/variables-config":                s.variablesConfig,
		"PUT /api/apps/{id}/variables-config":                s.setVariablesConfig,
		"GET /api/apps/{id}/variables-export":                s.variablesExport,
		"PUT /api/apps/{id}/variables-replace":               s.replaceVariables,
		"GET /api/apps/{id}/variables/{name}":                s.variable,
		"DELETE /api/apps/{id}/variables/{name}":             s.deleteVariable,
		"GET /api/deployments":                               s.recentDeployments,
		"GET /api/server":                                    s.machine,
		"GET /api/deployments/{id}":                          s.deployment,
		"POST /api/deployments/{id}/cancel":                  s.cancelDeployment,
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

func (s *server) projectIcon(w http.ResponseWriter, r *http.Request) {
	data, err := s.store.ProjectIcon(r.Context(), pathID(r))
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, problem.PhotoMissing)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, no-cache")
	_, _ = w.Write(data)
}

func (s *server) setProjectIcon(w http.ResponseWriter, r *http.Request) {
	iconID, body, ok := s.readCleanedPhoto(w, r)
	if !ok {
		return
	}
	id := pathID(r)
	if err := s.store.SetProjectIcon(r.Context(), id, iconID, body); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "project.icon.update", strconv.FormatInt(id, 10), "")
	s.reply(w, r, http.StatusOK, map[string]string{"icon": iconID}, nil)
}

func (s *server) deleteProjectIcon(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	if err := s.store.SetProjectIcon(r.Context(), id, "", nil); err != nil {
		s.done(w, r, err)
		return
	}
	s.audit(r, "project.icon.delete", strconv.FormatInt(id, 10), "")
	w.WriteHeader(http.StatusNoContent)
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

type appPayload struct {
	Name           string            `json:"name"`
	Repo           string            `json:"repo"`
	Description    string            `json:"description"`
	Branch         string            `json:"branch"`
	Domain         string            `json:"domain"`
	Port           int               `json:"port"`
	SSHKeyID       *int64            `json:"sshKeyId"`
	Kind           string            `json:"kind"`
	SourceType     string            `json:"sourceType"`
	TemplateID     string            `json:"templateId"`
	Image          string            `json:"image"`
	ComposeYAML    string            `json:"composeYaml"`
	Command        string            `json:"command"`
	PrimaryService string            `json:"primaryService"`
	HealthMode     string            `json:"healthMode"`
	DeployNow      bool              `json:"deployNow"`
	DomainHTTP     bool              `json:"domainHttp"`
	Env            map[string]string `json:"env"`
}

func (s *server) readAppPayload(w http.ResponseWriter, r *http.Request, existing *store.App) (a project.App, tpl *catalog.Template, raw appPayload, ok bool) {
	if !s.readJSONLimit(w, r, &raw, maxAppBody) {
		return a, nil, raw, false
	}
	var fallbackSSH int64
	if existing != nil {
		fallbackSSH = existing.SSHKeyID
	}
	sshID := fallbackSSH
	if raw.SSHKeyID != nil {
		sshID = *raw.SSHKeyID
	}
	a = project.App{
		Name:           raw.Name,
		Repo:           raw.Repo,
		Description:    raw.Description,
		Branch:         raw.Branch,
		Domain:         raw.Domain,
		Port:           raw.Port,
		SSHKeyID:       sshID,
		Kind:           raw.Kind,
		SourceType:     raw.SourceType,
		TemplateID:     raw.TemplateID,
		Image:          raw.Image,
		ComposeYAML:    raw.ComposeYAML,
		Command:        raw.Command,
		PrimaryService: raw.PrimaryService,
		HealthMode:     raw.HealthMode,
	}
	if existing != nil {
		if a.Kind == "" {
			a.Kind = existing.Kind
		}
		if a.SourceType == "" {
			a.SourceType = existing.SourceType
		}
		if a.TemplateID == "" {
			a.TemplateID = existing.TemplateID
		}
		if a.Image == "" {
			a.Image = existing.Image
		}
		if a.ComposeYAML == "" {
			a.ComposeYAML = existing.ComposeYAML
		}
		if a.Command == "" {
			a.Command = existing.Command
		}
		if a.PrimaryService == "" {
			a.PrimaryService = existing.PrimaryService
		}
		if a.HealthMode == "" {
			a.HealthMode = existing.HealthMode
		}
	}
	if raw.TemplateID != "" && existing == nil {
		found, exists := catalog.Find(raw.TemplateID)
		if !exists {
			fieldError(w, "templateId", problem.FormInvalid)
			return a, nil, raw, false
		}
		tpl = &found
		if a.Name == "" {
			a.Name = found.ID
		}
		if a.Description == "" {
			a.Description = found.Description
		}
		a.Kind = string(found.Kind)
		if a.SourceType == "" {
			a.SourceType = found.SourceType
		}
		if a.Image == "" {
			a.Image = found.Image
		}
		if a.ComposeYAML == "" {
			a.ComposeYAML = found.ComposeYAML
		}
		if a.Command == "" {
			a.Command = found.Command
		}
		if a.PrimaryService == "" {
			a.PrimaryService = found.PrimaryService
		}
		if a.HealthMode == "" {
			a.HealthMode = found.HealthMode
		}
		if a.Port == 0 && found.DefaultPort > 0 {
			a.Port = found.DefaultPort
		}
	}
	if a.SSHKeyID > 0 {
		if _, err := s.store.SSHKey(r.Context(), a.SSHKeyID); err != nil {
			fieldError(w, "sshKeyId", problem.SSHKeyInvalid)
			return a, nil, raw, false
		}
	}
	a, fields := a.Clean()
	if len(fields) > 0 {
		writeJSON(w, http.StatusUnprocessableEntity, errorBody{Error: problem.FormInvalid, Fields: fields})
		return a, nil, raw, false
	}
	return a, tpl, raw, true
}

var volSlugClean = regexp.MustCompile(`[^a-z0-9]+`)

func volumeSlug(mountPath string, idx int) string {
	s := strings.ToLower(strings.Trim(mountPath, "/"))
	s = strings.Trim(volSlugClean.ReplaceAllString(s, "-"), "-")
	if len(s) < 2 {
		return fmt.Sprintf("vol-%d", idx+1)
	}
	if len(s) > 36 {
		s = strings.Trim(s[:36], "-")
	}
	return s
}

func (s *server) createApp(w http.ResponseWriter, r *http.Request) {
	in, tpl, raw, ok := s.readAppPayload(w, r, nil)
	if !ok {
		return
	}
	a, err := s.store.CreateApp(r.Context(), pathID(r), in)
	if err != nil {
		s.reply(w, r, 0, nil, err)
		return
	}
	if a.Domain != "" && raw.DomainHTTP {
		domains, dErr := s.store.Domains(r.Context(), a.ID)
		if dErr == nil && len(domains) > 0 {
			domains[0].HTTP = true
			_ = s.store.SetDomains(r.Context(), a.ID, domains)
		}
	}
	if tpl != nil {
		hp := tpl.HealthPath
		if hp == "" {
			hp = "/"
		}
		ht := tpl.DefaultTimeout
		if ht == 0 {
			ht = 180
		}
		if hp != "/" || ht != 60 {
			_ = s.store.UpdateAppHealth(r.Context(), a.ID, hp, ht)
		}
		for i, mp := range tpl.Volumes {
			if cleaned, wrong := project.CleanMountPath(mp); wrong == "" {
				_, _ = s.store.AddVolume(r.Context(), a.ID, volumeSlug(cleaned, i), cleaned)
			}
		}
		if len(tpl.Env) > 0 || len(raw.Env) > 0 {
			var vars []project.AppVariable
			seen := map[string]bool{}
			generated := make(map[string]string, len(tpl.Env))
			general, _ := s.store.GeneralSettings(r.Context())
			for _, ev := range tpl.Env {
				var val string
				if override, hasOverride := raw.Env[ev.Name]; hasOverride && override != "" {
					val = override
				} else if ev.HashBcryptOf != "" {
					if src, has := generated[ev.HashBcryptOf]; has && src != "" {
						if hashed, hErr := bcrypt.GenerateFromPassword([]byte(src), 10); hErr == nil {
							val = string(hashed)
						}
					}
				} else {
					val = ev.GenerateValue()
				}
				if tpl.NeedsHostIP && ev.Name == "WG_HOST" && raw.Env["WG_HOST"] == "" {
					if a.Domain != "" {
						val = a.Domain
					} else if general.PublicIPv4 != "" {
						val = general.PublicIPv4
					}
				}
				generated[ev.Name] = val
				seen[ev.Name] = true
				vars = append(vars, project.AppVariable{
					Variable: project.Variable{Name: ev.Name, Value: val},
					Runtime:  true,
					Literal:  ev.Literal,
				})
			}
			for name, val := range raw.Env {
				if seen[name] {
					continue
				}
				v, fields := (project.Variable{Name: name, Value: val}).Clean()
				if len(fields) == 0 {
					vars = append(vars, project.AppVariable{Variable: v, Runtime: true})
				}
			}
			_ = s.deploys.SetAppVariables(r.Context(), a.ID, vars)
		}
		if tpl.SourceType == "compose" {
			cfg, err := s.store.VariableSettings(r.Context(), a.ID)
			if err == nil {
				cfg.IncludeDefaults = true
				_ = s.store.SetVariableSettings(r.Context(), a.ID, cfg)
			}
		}
		if refreshed, err := s.store.App(r.Context(), a.ID); err == nil {
			a = refreshed
		}
	}
	if raw.DeployNow {
		_, _ = s.deploys.Deploy(r.Context(), a.ID)
		if refreshed, err := s.store.App(r.Context(), a.ID); err == nil {
			a = refreshed
		}
	}
	s.audit(r, "app.create", strconv.FormatInt(a.ID, 10), a.Name)
	s.reply(w, r, http.StatusCreated, s.viewApps(r.Context(), []store.App{a})[0], nil)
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
	case errors.Is(err, store.ErrTaskBusy):
		writeError(w, http.StatusConflict, "task_busy")
	default:
		code, known := deployer.ProblemOf(err)
		switch {
		case !known:
			internalError(w, r, err)
		case code == problem.NotDeployed || code == problem.DeploymentNotActive || code == problem.CannotRollback || code == "app_backup_stop_required" || code == "app_backup_busy" || code == "app_backup_unsupported":
			writeError(w, http.StatusConflict, code)
		case code == "app_backup_invalid":
			writeError(w, http.StatusUnprocessableEntity, code)
		case code == "app_backup_too_large":
			writeError(w, http.StatusRequestEntityTooLarge, code)
		default:
			log.Printf("%s %s: %v", r.Method, r.URL.Path, err)
			writeError(w, http.StatusServiceUnavailable, code)
		}
	}
}
