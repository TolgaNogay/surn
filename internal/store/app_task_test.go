package store

import (
	"errors"
	"testing"
)

func TestTaskClaimsAndIsolation(t *testing.T) {
	st, _ := openTemp(t)
	ctx := t.Context()
	app := newApp(t, st, "tasks", "example.com")
	task, err := st.SaveAppTask(ctx, AppTask{AppID: app.ID, Name: "cleanup", Command: "echo hello", Cron: "* * * * *", Timezone: "UTC", TimeoutSec: 60, Enabled: true})
	if err != nil {
		t.Fatal(err)
	}
	tasks, err := st.AppTasks(ctx, app.ID)
	if err != nil {
		t.Fatal(err)
	}
	task = tasks[0]
	if _, _, err := st.StartAppTask(ctx, app.ID+1, task.ID, 0, 0); !errors.Is(err, ErrNotFound) {
		t.Fatal("cross-app run", err)
	}
	_, run, err := st.StartAppTask(ctx, app.ID, task.ID, 600, task.Revision)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.StartAppTask(ctx, app.ID, task.ID, 0, 0); !errors.Is(err, ErrTaskBusy) {
		t.Fatal("overlap allowed", err)
	}
	if err := st.DeleteAppTask(ctx, app.ID, task.ID); !errors.Is(err, ErrTaskBusy) {
		t.Fatal("deleted running task", err)
	}
	run.Status = "succeeded"
	if err := st.FinishAppTask(ctx, run); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.StartAppTask(ctx, app.ID, task.ID, 600, task.Revision); !errors.Is(err, ErrTaskBusy) {
		t.Fatal("same minute repeated", err)
	}
	// Editing between selecting a due task and claiming it invalidates the old revision.
	task.Command = "echo changed"
	if _, err := st.SaveAppTask(ctx, task); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.StartAppTask(ctx, app.ID, task.ID, 660, task.Revision); !errors.Is(err, ErrTaskBusy) {
		t.Fatal("stale schedule executed", err)
	}
	if err := st.DeleteAppTask(ctx, app.ID, task.ID); err != nil {
		t.Fatal(err)
	}
	runs, err := st.AppTaskRuns(ctx, app.ID)
	if err != nil || len(runs) != 0 {
		t.Fatal("history not removed", runs, err)
	}
}
