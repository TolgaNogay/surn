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

// App is an application as its owner describes it: where the code is and how it is reached.
type App struct {
	Name        string `json:"name"`
	Repo        string `json:"repo"`
	Description string `json:"description"`
	Branch      string `json:"branch"` // empty for the default one of the repository
	Domain      string `json:"domain"` // empty without one
	Port        int    `json:"port"`   // the port the app listens on inside its container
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
	a.Repo = strings.TrimRight(strings.TrimSpace(a.Repo), "/")
	if !validRepo(a.Repo) {
		fields["repo"] = problem.RepoInvalid
	}
	if a.Branch = strings.TrimSpace(a.Branch); a.Branch != "" && !validBranch(a.Branch) {
		fields["branch"] = problem.BranchInvalid
	}
	a.Domain = strings.ToLower(strings.TrimSpace(a.Domain))
	for _, scheme := range []string{"https://", "http://"} {
		a.Domain = strings.TrimPrefix(a.Domain, scheme)
	}
	a.Domain = strings.TrimSuffix(a.Domain, "/")
	if a.Domain != "" && !validDomain(a.Domain) {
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

// Variable is an environment variable of an app.
type Variable struct{ Name, Value string }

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
	if err != nil || len(repo) > 300 || u.Scheme != "https" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || !validDomain(u.Hostname()) {
		return false
	}
	// Compared with the typed text, so escaped characters are refused too.
	path, ok := strings.CutPrefix(repo, "https://"+u.Host+"/")
	parts := strings.Split(path, "/")
	return ok && len(parts) >= 2 && allMatch(parts, repoPart)
}

func validBranch(branch string) bool {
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

func validDomain(domain string) bool {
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
