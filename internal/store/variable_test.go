package store

import (
	"context"
	"testing"

	"surn/internal/project"
)

func TestVariables(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web, api := newApp(t, s, "web", ""), newApp(t, s, "api", "")
	set := func(app int64, list ...Variable) {
		t.Helper()
		if err := s.SetVariables(ctx, app, list); err != nil {
			t.Fatal(err)
		}
	}
	set(web.ID, Variable{"B", []byte("1")}, Variable{"A", []byte("2")})
	set(web.ID, Variable{"B", []byte("3")})
	set(api.ID, Variable{"A", []byte("x")})
	list, err := s.Variables(ctx, web.ID)
	if err != nil || len(list) != 2 || list[0].Name != "A" || list[1].Name != "B" || string(list[1].Sealed) != "3" {
		t.Errorf("variables = %v, %v", list, err)
	}
	wantErr(t, "missing app", s.SetVariables(ctx, 99, []Variable{{"A", []byte("1")}}), ErrNotFound)
	wantErr(t, "delete a missing one", s.DeleteVariable(ctx, web.ID, "C"), ErrNotFound)
	if err := s.DeleteVariable(ctx, web.ID, "A"); err != nil {
		t.Error(err)
	}
	if list, _ := s.Variables(ctx, api.ID); len(list) != 1 {
		t.Errorf("another app lost its variables: %v", list)
	}
	if err := s.DeleteApp(ctx, web.ID); err != nil {
		t.Errorf("delete an app with variables: %v", err)
	}
}

func TestVariableSettingsAndReplace(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web := newApp(t, s, "web", "")

	cfg, err := s.VariableSettings(ctx, web.ID)
	if err != nil || cfg.Order != "name" || cfg.BuildSecrets != "args" || cfg.IncludeDefaults || cfg.LogValues != "hide" {
		t.Fatalf("defaults = %+v, %v", cfg, err)
	}
	next := project.VariableSettings{Order: "created", BuildSecrets: "secrets", IncludeDefaults: true, LogValues: "show"}
	if err := s.SetVariableSettings(ctx, web.ID, next); err != nil {
		t.Fatal(err)
	}
	got, err := s.VariableSettings(ctx, web.ID)
	if err != nil || got != next {
		t.Fatalf("got = %+v, want %+v, err = %v", got, next, err)
	}

	if err := s.ReplaceAppVariables(ctx, web.ID, []AppVariable{
		{Name: "ZEBRA", Sealed: []byte("1"), Buildtime: true, Runtime: false, Literal: true},
		{Name: "ALPHA", Sealed: []byte("2"), Buildtime: false, Runtime: true},
	}); err != nil {
		t.Fatal(err)
	}
	list, err := s.AppVariables(ctx, web.ID)
	if err != nil || len(list) != 2 || list[0].Name != "ZEBRA" || list[1].Name != "ALPHA" || !list[0].Buildtime || list[0].Runtime || !list[0].Literal {
		t.Errorf("created order = %+v, %v", list, err)
	}
}

func TestRecentDeployments(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web, api := newApp(t, s, "web", ""), newApp(t, s, "api", "")
	for _, app := range []int64{web.ID, web.ID, api.ID} {
		if _, err := s.CreateDeployment(ctx, app); err != nil {
			t.Fatal(err)
		}
	}
	list, err := s.RecentDeployments(ctx, 2)
	if err != nil || len(list) != 2 || list[0].App != "api" || list[1].App != "web" || list[1].ID != 2 || list[0].Project != "Blog" || list[0].Environment != "production" {
		t.Errorf("recent = %+v, %v", list, err)
	}
}
