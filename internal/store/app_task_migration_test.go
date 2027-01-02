package store

import "testing"

func TestTaskDeploymentMigrationPreservesExistingRuns(t *testing.T) {
	st, path := openTemp(t)
	app := newApp(t, st, "migrate", "example.com")
	task, err := st.SaveAppTask(t.Context(), AppTask{AppID: app.ID, Name: "task", Command: "echo hello", Cron: "* * * * *", Timezone: "UTC", TimeoutSec: 60})
	if err != nil {
		t.Fatal(err)
	}
	_, run, err := st.StartAppTask(t.Context(), app.ID, task.ID, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	run.Status = "succeeded"
	run.Output = "retained output"
	if err := st.FinishAppTask(t.Context(), run); err != nil {
		t.Fatal(err)
	}
	// Reproduce the pre-upgrade schema used by the running development panel.
	if _, err := st.db.Exec("ALTER TABLE app_task_run DROP COLUMN deployment_id"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE team_invite DROP COLUMN accepted_at"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE team_member DROP COLUMN username"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE team_member DROP COLUMN password_hash"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE session DROP COLUMN member_id"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE feedback DROP COLUMN owner_key"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE api_key DROP COLUMN last_used_ip"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE advanced_settings DROP COLUMN monitor_warning_percent"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("ALTER TABLE advanced_settings DROP COLUMN monitor_critical_percent"); err != nil {
		t.Fatal(err)
	}
	if _, err := st.db.Exec("PRAGMA user_version = 33"); err != nil {
		t.Fatal(err)
	}
	if err := st.Close(); err != nil {
		t.Fatal(err)
	}
	migrated, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer migrated.Close()
	rows, err := migrated.AppTaskRuns(t.Context(), app.ID)
	if err != nil || len(rows) != 1 || rows[0].Output != "retained output" {
		t.Fatalf("migration lost history: %+v %v", rows, err)
	}
	if err := migrated.SetAppTaskDeployment(t.Context(), run.ID, 42); err == nil {
		t.Fatal("completed run should not become active")
	}
	// Verify the new column can be used by new runs after migration.
	_, next, err := migrated.StartAppTask(t.Context(), app.ID, task.ID, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := migrated.SetAppTaskDeployment(t.Context(), next.ID, 42); err != nil {
		t.Fatal(err)
	}
}
