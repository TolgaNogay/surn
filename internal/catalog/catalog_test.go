package catalog_test

import (
	"strings"
	"testing"

	"golang.org/x/crypto/bcrypt"

	"surn/internal/catalog"
	"surn/internal/docker"
	"surn/internal/project"
)

func TestCatalogTemplatesValid(t *testing.T) {
	t.Parallel()
	items := catalog.List()
	if len(items) == 0 {
		t.Fatal("catalog must not be empty")
	}
	seen := map[string]bool{}
	for _, tpl := range items {
		t.Run(tpl.ID, func(t *testing.T) {
			if tpl.ID == "" || seen[tpl.ID] {
				t.Fatalf("duplicate or empty template ID %q", tpl.ID)
			}
			seen[tpl.ID] = true

			repo := ""
			if tpl.SourceType == "git" {
				repo = "https://github.com/example/demo"
			}
			app := project.App{
				Name:           tpl.ID,
				Description:    tpl.Description,
				Repo:           repo,
				Port:           tpl.DefaultPort,
				Kind:           string(tpl.Kind),
				SourceType:     tpl.SourceType,
				TemplateID:     tpl.ID,
				Image:          tpl.Image,
				ComposeYAML:    tpl.ComposeYAML,
				Command:        tpl.Command,
				PrimaryService: tpl.PrimaryService,
				HealthMode:     tpl.HealthMode,
			}
			if _, fields := app.Clean(); len(fields) > 0 {
				t.Fatalf("Clean() rejected template defaults: %v", fields)
			}
			if tpl.SourceType == "compose" {
				primary := tpl.PrimaryService
				if primary == "" {
					primary = docker.InferPrimaryService(tpl.ComposeYAML)
				}
				if primary == "" || !strings.Contains(tpl.ComposeYAML, primary+":") {
					t.Fatalf("compose primary service %q missing in YAML", primary)
				}
			}
			for _, vol := range tpl.Volumes {
				if _, code := project.CleanMountPath(vol); code != "" {
					t.Fatalf("invalid volume path %q: %s", vol, code)
				}
			}
			generated := map[string]string{}
			for _, ev := range tpl.Env {
				val := ev.GenerateValue()
				if ev.HashBcryptOf != "" {
					src := generated[ev.HashBcryptOf]
					if src == "" {
						t.Fatalf("HashBcryptOf target %q missing or empty", ev.HashBcryptOf)
					}
					hashed, err := bcrypt.GenerateFromPassword([]byte(src), bcrypt.MinCost)
					if err != nil {
						t.Fatalf("bcrypt: %v", err)
					}
					val = string(hashed)
				}
				generated[ev.Name] = val
				if _, fields := (project.Variable{Name: ev.Name, Value: val}).Clean(); len(fields) > 0 {
					t.Fatalf("invalid env var %q: %v", ev.Name, fields)
				}
			}
		})
	}
}

func TestPursaeCatalogEntry(t *testing.T) {
	tpl, ok := catalog.Find("pursae")
	if !ok {
		t.Fatal("pursae template missing")
	}
	if tpl.Kind != catalog.KindService || tpl.SourceType != "git" {
		t.Fatalf("unexpected pursae source: kind=%q source=%q", tpl.Kind, tpl.SourceType)
	}
	if tpl.Repository != "https://github.com/pursae/pursae" {
		t.Fatalf("unexpected pursae repository %q", tpl.Repository)
	}
}
