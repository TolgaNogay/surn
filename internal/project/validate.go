// Package project holds the rules for what people may type about their projects.
package project

import (
	"net/url"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"surn/internal/problem"
)

// App is an application, database, or 1-click service as its owner describes it.
type App struct {
	Name           string `json:"name"`
	Repo           string `json:"repo"`
	Description    string `json:"description"`
	Branch         string `json:"branch"` // empty for the default one of the repository
	Domain         string `json:"domain"` // empty without one
	Port           int    `json:"port"`   // the port the app listens on inside its container
	SSHKeyID       int64  `json:"sshKeyId,omitempty"`
	ServerID       int64  `json:"serverId,omitempty"`
	Kind           string `json:"kind"`                     // application, database, service
	SourceType     string `json:"sourceType"`               // git, dockerfile, compose, image
	TemplateID     string `json:"templateId,omitempty"`     // e.g. wordpress, postgresql, uptime-kuma
	Image          string `json:"image,omitempty"`          // prebuilt docker image ref
	ComposeYAML    string `json:"composeYaml,omitempty"`    // docker-compose.yml or inline Dockerfile
	Command        string `json:"command,omitempty"`        // optional container command override
	PrimaryService string `json:"primaryService,omitempty"` // compose service exposed via proxy
	HealthMode     string `json:"healthMode"`               // http or tcp
}

var (
	slug       = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$`)
	repoPart   = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	branchPart = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	domainPart = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	hasLetter  = regexp.MustCompile(`[a-z]`)
)

// CleanName tidies a project name. The code is empty when the name is fine.
func CleanName(name string) (clean string, wrong problem.Code) {
	clean = oneLine(name)
	switch {
	case clean == "":
		return clean, problem.NameMissing
	case utf8.RuneCountInString(clean) > 60:
		return clean, problem.NameLong
	case !visible(clean):
		return clean, problem.NameCharacters
	}
	return clean, ""
}

// CleanDescription tidies the text about a project, which may be empty.
func CleanDescription(text string) (clean string, wrong problem.Code) {
	clean = oneLine(text)
	switch {
	case utf8.RuneCountInString(clean) > 200:
		return clean, problem.DescriptionLong
	case !visible(clean):
		return clean, problem.NameCharacters
	}
	return clean, ""
}

func oneLine(text string) string { return strings.Join(strings.Fields(text), " ") }

func visible(text string) bool {
	return !strings.ContainsFunc(text, func(r rune) bool { return !unicode.IsPrint(r) })
}

// CleanSlug tidies the name of an environment or app, which will be part of container names.
func CleanSlug(name string) (clean string, wrong problem.Code) {
	clean = strings.ToLower(strings.TrimSpace(name))
	if !slug.MatchString(clean) {
		return clean, problem.SlugInvalid
	}
	return clean, ""
}

// Clean tidies the app and returns a code for every field that needs a change.
func (a App) Clean() (App, map[string]problem.Code) {
	fields := map[string]problem.Code{}
	var wrong problem.Code
	if a.Name, wrong = CleanSlug(a.Name); wrong != "" {
		fields["name"] = wrong
	}
	if a.Description, wrong = CleanDescription(a.Description); wrong != "" {
		fields["description"] = wrong
	}
	a.Kind = strings.ToLower(strings.TrimSpace(a.Kind))
	if a.Kind == "" {
		a.Kind = "application"
	}
	if a.Kind != "application" && a.Kind != "database" && a.Kind != "service" {
		fields["kind"] = problem.FormInvalid
	}
	a.SourceType = strings.ToLower(strings.TrimSpace(a.SourceType))
	if a.SourceType == "" {
		a.SourceType = "git"
	}
	if a.SourceType != "git" && a.SourceType != "dockerfile" && a.SourceType != "compose" && a.SourceType != "image" {
		fields["sourceType"] = problem.FormInvalid
	}
	a.TemplateID = strings.ToLower(strings.TrimSpace(a.TemplateID))
	a.Image = strings.TrimSpace(a.Image)
	a.ComposeYAML = strings.ReplaceAll(a.ComposeYAML, "\r\n", "\n")
	a.Command = strings.TrimSpace(a.Command)
	a.PrimaryService = strings.TrimSpace(a.PrimaryService)
	a.HealthMode = strings.ToLower(strings.TrimSpace(a.HealthMode))
	if a.HealthMode == "" {
		if a.Kind == "database" {
			a.HealthMode = "tcp"
		} else {
			a.HealthMode = "http"
		}
	}
	if a.HealthMode != "http" && a.HealthMode != "tcp" {
		fields["healthMode"] = problem.FormInvalid
	}

	a.Repo = strings.TrimRight(strings.TrimSpace(a.Repo), "/")
	switch a.SourceType {
	case "git":
		if a.SSHKeyID < 0 || !validRepoWithSSH(a.Repo, a.SSHKeyID > 0) {
			fields["repo"] = problem.RepoInvalid
		}
	case "image":
		if !validImageRef(a.Image) {
			fields["image"] = problem.ImageInvalid
		}
	case "compose":
		if strings.TrimSpace(a.ComposeYAML) == "" || len(a.ComposeYAML) > 256<<10 || !utf8.ValidString(a.ComposeYAML) || strings.ContainsRune(a.ComposeYAML, 0) {
			fields["composeYaml"] = problem.ComposeInvalid
		}
	case "dockerfile":
		hasRepo := a.Repo != ""
		hasInline := strings.TrimSpace(a.ComposeYAML) != ""
		if !hasRepo && !hasInline {
			fields["composeYaml"] = problem.ComposeInvalid
		}
		if hasRepo && (a.SSHKeyID < 0 || !validRepoWithSSH(a.Repo, a.SSHKeyID > 0)) {
			fields["repo"] = problem.RepoInvalid
		}
		if hasInline && (len(a.ComposeYAML) > 256<<10 || !utf8.ValidString(a.ComposeYAML) || strings.ContainsRune(a.ComposeYAML, 0)) {
			fields["composeYaml"] = problem.ComposeInvalid
		}
	}
	if a.Branch = strings.TrimSpace(a.Branch); a.Branch != "" && !ValidBranch(a.Branch) {
		fields["branch"] = problem.BranchInvalid
	}
	a.Domain = strings.ToLower(strings.TrimSpace(a.Domain))
	for _, scheme := range []string{"https://", "http://"} {
		a.Domain = strings.TrimPrefix(a.Domain, scheme)
	}
	a.Domain = strings.TrimSuffix(a.Domain, "/")
	if a.Domain != "" && !ValidDomain(a.Domain) {
		fields["domain"] = problem.DomainInvalid
	}
	if a.Port == 0 {
		a.Port = 3000
	}
	if a.Port < 1 || a.Port > 65535 {
		fields["port"] = problem.PortInvalid
	}
	return a, fields
}

func validImageRef(ref string) bool {
	if ref == "" || len(ref) > 300 {
		return false
	}
	if strings.ContainsFunc(ref, func(r rune) bool { return unicode.IsSpace(r) || r < 0x20 || r == 0x7f }) {
		return false
	}
	if strings.HasPrefix(ref, "-") || strings.Contains(ref, "..") {
		return false
	}
	return imageReference.MatchString(ref)
}

var imageReference = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/:@-]*$`)
var sshLoginName = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$`)

// ValidSSHUser keeps a login name separate from SSH options and shell syntax.
func ValidSSHUser(user string) bool { return sshLoginName.MatchString(user) }

// Variable is an environment variable of an app.
type Variable struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// AppVariable extends Variable with build/runtime visibility and literal mode.
type AppVariable struct {
	Variable
	Buildtime bool `json:"buildtime"`
	Runtime   bool `json:"runtime"`
	Literal   bool `json:"literal"`
}

// VariableSettings configures how an app's variables are ordered, built, and logged.
type VariableSettings struct {
	Order           string `json:"order"`
	BuildSecrets    string `json:"buildSecrets"`
	IncludeDefaults bool   `json:"includeDefaults"`
	LogValues       string `json:"logValues"`
}

// Clean validates VariableSettings and fills empty fields with safe defaults.
func (s VariableSettings) Clean() (VariableSettings, map[string]problem.Code) {
	fields := map[string]problem.Code{}
	if s.Order == "" {
		s.Order = "name"
	}
	if s.Order != "name" && s.Order != "created" {
		fields["order"] = problem.FormInvalid
	}
	if s.BuildSecrets == "" {
		s.BuildSecrets = "args"
	}
	if s.BuildSecrets != "args" && s.BuildSecrets != "secrets" {
		fields["buildSecrets"] = problem.FormInvalid
	}
	if s.LogValues == "" {
		s.LogValues = "hide"
	}
	if s.LogValues != "hide" && s.LogValues != "show" {
		fields["logValues"] = problem.FormInvalid
	}
	return s, fields
}

var variableName = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,199}$`)

// Clean tidies the variable and returns a code for every field that needs a change.
func (v Variable) Clean() (Variable, map[string]problem.Code) {
	fields := map[string]problem.Code{}
	v.Name = strings.TrimSpace(v.Name)
	v.Value = strings.ReplaceAll(v.Value, "\r\n", "\n")
	switch {
	case !variableName.MatchString(v.Name):
		fields["name"] = problem.VariableName
	case v.Name == "PORT": // comes from the settings, or the health check would look elsewhere
		fields["name"] = problem.VariableReserved
	}
	if len(v.Value) > 32<<10 || !utf8.ValidString(v.Value) || strings.ContainsRune(v.Value, 0) {
		fields["value"] = problem.VariableValue
	}
	return v, fields
}

// validRepo allows only plain https addresses. Git also understands local paths and
// "ext::" commands, and an address with a password in it would end up in logs.
func validRepo(repo string) bool {
	u, err := url.Parse(repo)
	if err != nil || len(repo) > 300 || u.Scheme != "https" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !ValidDomain(u.Hostname()) {
		return false
	}
	// Compared with the typed text, so escaped characters are refused too.
	path, ok := strings.CutPrefix(repo, "https://"+u.Host+"/")
	parts := strings.Split(path, "/")
	return ok && len(parts) >= 2 && allMatch(parts, repoPart)
}

var sshUserPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$`)

func validRepoWithSSH(repo string, allowSSH bool) bool {
	if validRepo(repo) {
		return true
	}
	if !allowSSH || len(repo) > 300 || strings.ContainsFunc(repo, func(r rune) bool { return unicode.IsSpace(r) || r < 0x20 || r == 0x7f }) {
		return false
	}
	// Supports git@host:owner/repo(.git) and ssh://git@host/owner/repo(.git).
	if strings.HasPrefix(repo, "ssh://") {
		u, err := url.Parse(repo)
		if err != nil || u.Scheme != "ssh" || u.RawQuery != "" || u.Fragment != "" || !ValidDomain(u.Hostname()) {
			return false
		}
		if u.User != nil && (!sshUserPattern.MatchString(u.User.Username()) || func() bool { _, has := u.User.Password(); return has }()) {
			return false
		}
		path := strings.TrimPrefix(u.Path, "/")
		parts := strings.Split(path, "/")
		return len(parts) >= 2 && allMatch(parts, repoPart)
	}
	user, rest, ok := strings.Cut(repo, "@")
	if !ok || !sshUserPattern.MatchString(user) {
		return false
	}
	host, path, ok := strings.Cut(rest, ":")
	if !ok || !ValidDomain(host) {
		return false
	}
	parts := strings.Split(path, "/")
	return len(parts) >= 2 && allMatch(parts, repoPart)
}

var reservedMountRoots = []string{"/", "/bin", "/boot", "/dev", "/etc", "/lib", "/lib64", "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var/run"}

// CleanMountPath validates an in-container volume mount target.
func CleanMountPath(raw string) (string, problem.Code) {
	p := strings.TrimSpace(raw)
	if len(p) == 0 || len(p) > 200 || !strings.HasPrefix(p, "/") || strings.Contains(p, "..") || strings.ContainsFunc(p, func(r rune) bool {
		return r < 0x20 || r == 0x7f || r == '\\' || r == ':' || r == ',' || unicode.IsSpace(r)
	}) {
		return "", problem.MountPathInvalid
	}
	if len(p) > 1 {
		p = strings.TrimRight(p, "/")
	}
	for _, root := range reservedMountRoots {
		if p == root || (root == "/var/run" && strings.HasPrefix(p, "/var/run")) {
			return "", problem.MountPathInvalid
		}
	}
	return p, ""
}

// CleanHealth validates health probe path and timeout in seconds.
func CleanHealth(rawPath string, timeout int) (string, int, map[string]problem.Code) {
	fields := map[string]problem.Code{}
	p := strings.TrimSpace(rawPath)
	if p == "" {
		p = "/"
	}
	if !strings.HasPrefix(p, "/") || len(p) > 256 || strings.ContainsFunc(p, func(r rune) bool {
		return r < 0x20 || r == 0x7f || unicode.IsSpace(r)
	}) {
		fields["healthPath"] = problem.HealthPathInvalid
	}
	if timeout == 0 {
		timeout = 60
	}
	if timeout < 5 || timeout > 300 {
		fields["healthTimeout"] = problem.HealthTimeoutInvalid
	}
	return p, timeout, fields
}

// CleanLimits validates per-app CPU, memory (MiB), and PID limits. Zero means default/unlimited.
func CleanLimits(memoryMB int, cpus float64, pidsLimit int) map[string]problem.Code {
	fields := map[string]problem.Code{}
	if memoryMB != 0 && (memoryMB < 64 || memoryMB > 65536) {
		fields["memoryMb"] = problem.LimitsInvalid
	}
	if cpus != 0 && (cpus < 0.1 || cpus > 64) {
		fields["cpus"] = problem.LimitsInvalid
	}
	if pidsLimit != 0 && (pidsLimit < 32 || pidsLimit > 16384) {
		fields["pidsLimit"] = problem.LimitsInvalid
	}
	return fields
}

// ValidBranch reports whether branch is a safe Git branch name.
func ValidBranch(branch string) bool {
	if len(branch) > 200 || strings.Contains(branch, "..") {
		return false
	}
	parts := strings.Split(branch, "/")
	for _, part := range parts {
		if strings.HasSuffix(part, ".") || strings.HasSuffix(part, ".lock") {
			return false
		}
	}
	return allMatch(parts, branchPart)
}

func ValidDomain(domain string) bool {
	parts := strings.Split(domain, ".")
	return len(domain) <= 253 && len(parts) >= 2 && allMatch(parts, domainPart) &&
		hasLetter.MatchString(parts[len(parts)-1]) // otherwise it is an IP address
}

func allMatch(parts []string, pattern *regexp.Regexp) bool {
	for _, part := range parts {
		if !pattern.MatchString(part) {
			return false
		}
	}
	return true
}
