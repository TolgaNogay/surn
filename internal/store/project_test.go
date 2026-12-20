package store

import (
	"context"
	"errors"
	"testing"

	"surn/internal/project"
)

func wantErr(t *testing.T, what string, got, want error) {
	t.Helper()
	if !errors.Is(got, want) {
		t.Errorf("%s: %v, want %v", what, got, want)
	}
}

func TestProjects(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	if list, err := s.Projects(ctx); err != nil || list == nil || len(list) != 0 {
		t.Fatalf("empty store: %v, %v", list, err)
	}
	a, err := s.CreateProject(ctx, "Blog", "yazılar")
	if err != nil {
		t.Fatal(err)
	}
	if a.Name != "Blog" || a.Description != "yazılar" || a.CreatedAt == 0 || len(a.Environments) != 1 || a.Environments[0].Name != "production" {
		t.Errorf("created = %+v", a)
	}
	_, err = s.CreateProject(ctx, "Blog", "")
	wantErr(t, "same name", err, ErrNameTaken)
	b, err := s.CreateProject(ctx, "Shop", "")
	if err != nil {
		t.Fatal(err)
	}
	wantErr(t, "rename to a taken name", s.UpdateProject(ctx, b.ID, "Blog", ""), ErrNameTaken)
	if err := s.UpdateProject(ctx, b.ID, "Store", "x"); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "update missing", s.UpdateProject(ctx, 99, "X", ""), ErrNotFound)
	list, err := s.Projects(ctx)
	if err != nil || len(list) != 2 || list[1].Name != "Store" || list[1].Description != "x" {
		t.Fatalf("list = %+v, %v", list, err)
	}
	if err := s.DeleteProject(ctx, b.ID); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "delete twice", s.DeleteProject(ctx, b.ID), ErrNotFound)
	// Names of containers and volumes will come from ids, so an id must never come back.
	if c, _ := s.CreateProject(ctx, "New", ""); c.ID <= b.ID {
		t.Errorf("id %d was used again", c.ID)
	}
}

func TestEnvironments(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	p, _ := s.CreateProject(ctx, "Blog", "")
	production := p.Environments[0].ID
	wantErr(t, "delete the only one", s.DeleteEnvironment(ctx, production), ErrLastEnvironment)
	e, err := s.CreateEnvironment(ctx, p.ID, "staging")
	if err != nil || e.Name != "staging" {
		t.Fatalf("%+v, %v", e, err)
	}
	_, err = s.CreateEnvironment(ctx, p.ID, "staging")
	wantErr(t, "same name", err, ErrNameTaken)
	_, err = s.CreateEnvironment(ctx, 99, "x")
	wantErr(t, "missing project", err, ErrNotFound)
	wantErr(t, "rename to a taken name", s.RenameEnvironment(ctx, e.ID, "production"), ErrNameTaken)
	wantErr(t, "rename missing", s.RenameEnvironment(ctx, 99, "x"), ErrNotFound)
	wantErr(t, "delete missing", s.DeleteEnvironment(ctx, 99), ErrNotFound)
	if err := s.RenameEnvironment(ctx, e.ID, "test"); err != nil {
		t.Fatal(err)
	}
	if err := s.DeleteEnvironment(ctx, production); err != nil {
		t.Fatal(err)
	}
	if list, _ := s.Projects(ctx); len(list[0].Environments) != 1 || list[0].Environments[0].Name != "test" {
		t.Errorf("list = %+v", list)
	}
}

func TestApps(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	p, _ := s.CreateProject(ctx, "Blog", "")
	env := p.Environments[0].ID
	web := project.App{Name: "web", Repo: "https://github.com/ada/web", Branch: "main", Domain: "example.com", Port: 3000}
	_, err := s.Apps(ctx, 99)
	wantErr(t, "apps of a missing environment", err, ErrNotFound)
	_, err = s.CreateApp(ctx, 99, web)
	wantErr(t, "create in a missing environment", err, ErrNotFound)
	if apps, err := s.Apps(ctx, env); err != nil || apps == nil || len(apps) != 0 {
		t.Errorf("no apps yet: %v, %v", apps, err)
	}
	created, err := s.CreateApp(ctx, env, web)
	if err != nil || created.App != web || created.ID == 0 {
		t.Fatalf("%+v, %v", created, err)
	}
	api := web
	api.Domain = "api.example.com"
	_, err = s.CreateApp(ctx, env, api)
	wantErr(t, "same name", err, ErrNameTaken)
	api.Name, api.Domain = "api", web.Domain
	_, err = s.CreateApp(ctx, env, api)
	wantErr(t, "same domain", err, ErrDomainTaken)
	for _, name := range []string{"api", "worker"} { // more than one app may have no domain
		if _, err := s.CreateApp(ctx, env, project.App{Name: name, Repo: web.Repo, Branch: "main", Port: 1}); err != nil {
			t.Fatal(err)
		}
	}
	web.Branch, web.Domain = "next", "new.example.com"
	if err := s.UpdateApp(ctx, created.ID, web); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "update missing", s.UpdateApp(ctx, 99, web), ErrNotFound)
	apps, err := s.Apps(ctx, env)
	if err != nil || len(apps) != 3 || apps[0].App != web {
		t.Errorf("apps = %+v, %v", apps, err)
	}
	if list, _ := s.Projects(ctx); list[0].Resources != 3 {
		t.Errorf("resources = %d, want 3", list[0].Resources)
	}
	wantErr(t, "delete a project with apps", s.DeleteProject(ctx, p.ID), ErrNotEmpty)
	if _, err := s.CreateEnvironment(ctx, p.ID, "staging"); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "delete an environment with apps", s.DeleteEnvironment(ctx, env), ErrNotEmpty)
	for _, a := range apps {
		if err := s.DeleteApp(ctx, a.ID); err != nil {
			t.Fatal(err)
		}
	}
	wantErr(t, "delete twice", s.DeleteApp(ctx, created.ID), ErrNotFound)
	if err := s.DeleteProject(ctx, p.ID); err != nil {
		t.Error(err)
	}
}
