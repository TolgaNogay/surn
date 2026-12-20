// Package project holds the rules for what people may type about their projects.
// Messages are in Turkish because the panel shows them as they are.
package project

import (
	"net/url"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// App is an application as its owner describes it: where the code is and how it is reached.
type App struct {
	Name   string `json:"name"`
	Repo   string `json:"repo"`
	Branch string `json:"branch"`
	Domain string `json:"domain"` // empty without one
	Port   int    `json:"port"`   // the port the app listens on inside its container
}

var (
	slug       = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$`)
	repoPart   = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	branchPart = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]*$`)
	domainPart = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	hasLetter  = regexp.MustCompile(`[a-z]`)
)

// CleanName tidies a project name. The message is empty when the name is fine.
func CleanName(name string) (clean, message string) {
	clean = strings.Join(strings.Fields(name), " ")
	switch {
	case clean == "":
		return clean, "Bir ad yaz."
	case utf8.RuneCountInString(clean) > 60:
		return clean, "En fazla 60 karakter olabilir."
	case strings.ContainsFunc(clean, func(r rune) bool { return !unicode.IsPrint(r) }):
		return clean, "Ad görünmeyen karakterler içeriyor."
	}
	return clean, ""
}

// CleanSlug tidies the name of an environment or app, which will be part of container names.
func CleanSlug(name string) (clean, message string) {
	clean = strings.ToLower(strings.TrimSpace(name))
	if !slug.MatchString(clean) {
		return clean, "Küçük harf, rakam ve tire kullan. En fazla 40 karakter, tire başta ve sonda olamaz."
	}
	return clean, ""
}

// Clean tidies the app and returns a message for every field that needs a change.
func (a App) Clean() (App, map[string]string) {
	fields := map[string]string{}
	var message string
	if a.Name, message = CleanSlug(a.Name); message != "" {
		fields["name"] = message
	}
	a.Repo = strings.TrimRight(strings.TrimSpace(a.Repo), "/")
	if !validRepo(a.Repo) {
		fields["repo"] = "https://github.com/kullanici/repo gibi bir adres yaz."
	}
	if a.Branch = strings.TrimSpace(a.Branch); a.Branch == "" {
		a.Branch = "main"
	}
	if !validBranch(a.Branch) {
		fields["branch"] = "Geçerli bir branch adı yaz, örneğin main."
	}
	a.Domain = strings.ToLower(strings.TrimSpace(a.Domain))
	for _, scheme := range []string{"https://", "http://"} {
		a.Domain = strings.TrimPrefix(a.Domain, scheme)
	}
	a.Domain = strings.TrimSuffix(a.Domain, "/")
	if a.Domain != "" && !validDomain(a.Domain) {
		fields["domain"] = "ornek.com veya blog.ornek.com gibi yaz. Türkçe harf kullanılamaz."
	}
	if a.Port == 0 {
		a.Port = 3000
	}
	if a.Port < 1 || a.Port > 65535 {
		fields["port"] = "1 ile 65535 arasında bir sayı yaz."
	}
	return a, fields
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
