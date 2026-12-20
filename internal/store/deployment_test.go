package store

import (
	"context"
	"path/filepath"
	"regexp"
	"testing"

	"surn/internal/project"
)

func newApp(t *testing.T, s *Store, name, domain string) App {
	t.Helper()
	ctx := context.Background()
	list, _ := s.Projects(ctx)
	if len(list) == 0 {
		p, err := s.CreateProject(ctx, "Blog", "")
		if err != nil {
			t.Fatal(err)
		}
		list = append(list, p)
	}
	a, err := s.CreateApp(ctx, list[0].Environments[0].ID, project.App{Name: name, Repo: "https://github.com/ada/web", Branch: "main", Domain: domain, Port: 3000})
	if err != nil {
		t.Fatal(err)
	}
	return a
}

func statuses(t *testing.T, s *Store, app int64) []Status {
	t.Helper()
	list, err := s.Deployments(context.Background(), app)
	if err != nil {
		t.Fatal(err)
	}
	out := make([]Status, len(list))
	for i, d := range list {
		out[i] = d.Status
	}
	return out
}

func wantStatuses(t *testing.T, s *Store, app int64, want ...Status) {
	t.Helper()
	got := statuses(t, s, app)
	if len(got) != len(want) {
		t.Fatalf("statuses = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("statuses = %v, want %v", got, want)
		}
	}
}

func TestInstanceID(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "a.db")
	a, _ := Open(path)
	first, err := a.InstanceID(ctx)
	a.Close()
	if err != nil || !regexp.MustCompile(`^[0-9a-f]{6}$`).MatchString(first) {
		t.Fatalf("id = %q, %v", first, err)
	}
	a, _ = Open(path)
	defer a.Close()
	other, _ := openTemp(t)
	if again, _ := a.InstanceID(ctx); again != first {
		t.Errorf("changed from %q to %q", first, again)
	}
	if id, _ := other.InstanceID(ctx); id == first {
		t.Error("two databases have the same id")
	}
}

func TestDeploymentQueue(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web, api := newApp(t, s, "web", ""), newApp(t, s, "api", "")
	if _, err := s.ClaimDeployment(ctx); err != ErrNotFound {
		t.Errorf("empty queue: %v", err)
	}
	_, err := s.CreateDeployment(ctx, 99)
	wantErr(t, "missing app", err, ErrNotFound)
	first, err := s.CreateDeployment(ctx, web.ID)
	if err != nil || first.Status != Queued || first.AppID != web.ID || first.CreatedAt == 0 {
		t.Fatalf("%+v, %v", first, err)
	}
	second, _ := s.CreateDeployment(ctx, web.ID) // replaces the one that still waits
	third, _ := s.CreateDeployment(ctx, api.ID)
	wantStatuses(t, s, web.ID, Queued, Cancelled)
	if d, err := s.ClaimDeployment(ctx); err != nil || d.ID != second.ID || d.Status != Building {
		t.Errorf("claimed %+v, %v", d, err)
	}
	if ok, _ := s.CancelQueued(ctx, second.ID); ok {
		t.Error("cancelled a running one")
	}
	if ok, _ := s.CancelQueued(ctx, third.ID); !ok {
		t.Error("did not cancel a waiting one")
	}
	s.SetStatus(ctx, second.ID, Starting)
	if err := s.SetCommit(ctx, second.ID, "abc", "Fix it"); err != nil {
		t.Fatal(err)
	}
	if err := s.FailInterrupted(ctx, "deploy_interrupted"); err != nil {
		t.Fatal(err)
	}
	d, err := s.Deployment(ctx, second.ID)
	if err != nil || d.Status != Failed || d.Problem != "deploy_interrupted" || d.FinishedAt == 0 || d.Commit != "abc" || d.Message != "Fix it" {
		t.Errorf("%+v, %v", d, err)
	}
	_, err = s.Deployment(ctx, 99)
	wantErr(t, "missing deployment", err, ErrNotFound)
}

func TestPromoteAndRoutes(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web, api := newApp(t, s, "web", "web.localhost"), newApp(t, s, "api", "")
	one, _ := s.CreateDeployment(ctx, web.ID)
	s.ClaimDeployment(ctx)
	if err := s.Promote(ctx, one.ID, 3000); err != nil {
		t.Fatal(err)
	}
	two, _ := s.CreateDeployment(ctx, web.ID)
	s.ClaimDeployment(ctx)
	if err := s.Promote(ctx, two.ID, 8080); err != nil {
		t.Fatal(err)
	}
	wantStatuses(t, s, web.ID, Live, Superseded)
	plain, _ := s.CreateDeployment(ctx, api.ID)
	s.ClaimDeployment(ctx)
	s.Promote(ctx, plain.ID, 1)

	live, err := s.LiveDeployments(ctx)
	if err != nil || len(live) != 2 {
		t.Fatalf("live = %+v, %v", live, err)
	}
	want := LiveDeployment{ID: two.ID, AppID: web.ID, ProjectID: 1, Domain: "web.localhost", Port: 8080}
	if live[0] != want {
		t.Errorf("live = %+v, want %+v", live[0], want)
	}
	three, _ := s.CreateDeployment(ctx, web.ID)
	a, err := s.App(ctx, web.ID)
	if err != nil || a.Live != two.ID || a.Latest != Queued || a.ProjectID != 1 || a.EnvironmentID != 1 || a.Name != "web" {
		t.Errorf("app = %+v, %v", a, err)
	}
	if err := s.Finish(ctx, three.ID, Failed, "deploy_build"); err != nil {
		t.Fatal(err)
	}
	if apps, _ := s.Apps(ctx, 1); apps[0].Latest != Failed || apps[0].Live != two.ID || apps[1].Live != plain.ID {
		t.Errorf("apps = %+v", apps)
	}
	if err := s.DeleteApp(ctx, web.ID); err != nil {
		t.Fatal(err)
	}
	wantErr(t, "promote after the app is gone", s.Promote(ctx, two.ID, 1), ErrNotFound)
	_, err = s.App(ctx, web.ID)
	wantErr(t, "missing app", err, ErrNotFound)
}

func TestPruneDeployments(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web := newApp(t, s, "web", "")
	live, _ := s.CreateDeployment(ctx, web.ID)
	s.ClaimDeployment(ctx)
	s.Promote(ctx, live.ID, 1)
	var ids []int64
	for range 4 {
		d, _ := s.CreateDeployment(ctx, web.ID)
		ids = append(ids, d.ID)
	}
	gone, err := s.PruneDeployments(ctx, web.ID, 2)
	if err != nil || len(gone) != 2 || gone[0] != ids[0] || gone[1] != ids[1] {
		t.Fatalf("gone = %v, %v", gone, err)
	}
	wantStatuses(t, s, web.ID, Queued, Cancelled, Live)
}

func TestCreateRollbackDeployment(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web := newApp(t, s, "web", "")

	first, _ := s.CreateDeployment(ctx, web.ID)
	s.ClaimDeployment(ctx)
	_ = s.SetCommit(ctx, first.ID, "1111111111111111111111111111111111111111", "Initial release")
	_ = s.Promote(ctx, first.ID, 3000)

	second, _ := s.CreateDeployment(ctx, web.ID)
	s.ClaimDeployment(ctx)
	_ = s.SetCommit(ctx, second.ID, "2222222222222222222222222222222222222222", "Second release")
	_ = s.Promote(ctx, second.ID, 3000)

	wantErr(t, "cannot rollback to live deployment", func() error {
		_, err := s.CreateRollbackDeployment(ctx, web.ID, second.ID)
		return err
	}(), ErrCannotRollback)

	third, err := s.CreateRollbackDeployment(ctx, web.ID, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if third.Status != Queued || third.RollbackFrom != first.ID || third.TargetCommit != "1111111111111111111111111111111111111111" || third.Message != "Initial release" {
		t.Fatalf("unexpected rollback deployment: %+v", third)
	}
	claimed, err := s.ClaimDeployment(ctx)
	if err != nil || claimed.TargetCommit != third.TargetCommit || claimed.RollbackFrom != first.ID {
		t.Fatalf("claimed = %+v, err = %v", claimed, err)
	}
}

func TestWebhookStore(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	web := newApp(t, s, "web", "")
	if _, err := s.Webhook(ctx, web.ID); err != ErrNotFound {
		t.Fatalf("got %v, want ErrNotFound", err)
	}
	w := AppWebhook{AppID: web.ID, Enabled: true, Token: "tok-123", SealedSecret: []byte("sealed"), Branch: "main"}
	if err := s.UpsertWebhook(ctx, w); err != nil {
		t.Fatal(err)
	}
	got, err := s.WebhookByToken(ctx, "tok-123")
	if err != nil || !got.Enabled || got.Branch != "main" || string(got.SealedSecret) != "sealed" {
		t.Fatalf("got = %+v, err = %v", got, err)
	}
	if err := s.RecordWebhookTrigger(ctx, web.ID, "triggered", "push refs/heads/main"); err != nil {
		t.Fatal(err)
	}
	got, _ = s.Webhook(ctx, web.ID)
	if got.LastStatus != "triggered" || got.LastEvent != "push refs/heads/main" || got.LastTriggeredAt == 0 {
		t.Fatalf("after trigger = %+v", got)
	}
}
