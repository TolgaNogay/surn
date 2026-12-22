package deployer_test

import (
	"fmt"
	"strings"
	"testing"

	"surn/internal/project"
	"surn/internal/store"
)

func TestTaskRedactionAndInterruptedRecovery(t *testing.T) {
	b := newBench(t)
	appID := b.app("tasks", "example.com")
	task, err := b.st.SaveAppTask(t.Context(), store.AppTask{AppID: appID, Name: "task", Command: "echo hello", Cron: "0 * * * *", Timezone: "UTC", TimeoutSec: 60, Enabled: false})
	if err != nil {
		t.Fatal(err)
	}
	// A run left by a terminated panel must be cleaned up before its slot is freed.
	_, pending, err := b.st.StartAppTask(t.Context(), appID, task.ID, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.st.SetAppTaskDeployment(t.Context(), pending.ID, 42); err != nil {
		t.Fatal(err)
	}
	b.run()
	b.wait("interrupted task recovery", func() bool {
		runs, _ := b.st.AppTaskRuns(t.Context(), appID)
		return len(runs) > 0 && runs[0].Problem == "task_interrupted"
	})
	if !strings.Contains(fmt.Sprint(b.fake.Calls()), fmt.Sprintf("stop-task 42 %d", pending.ID)) {
		t.Fatal("old task process group not stopped")
	}
	dep := b.deploy(appID)
	b.want(dep, store.Live, "")
	if err := b.d.SetVariables(t.Context(), appID, []project.Variable{{Name: "TOKEN", Value: "task"}}); err != nil {
		t.Fatal(err)
	}
	run, err := b.d.ExecuteAppTask(t.Context(), appID, task.ID, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	if run.Status != "succeeded" || strings.Contains(run.Output, "task") || !strings.Contains(run.Output, "••••••••") {
		t.Fatalf("task output not masked: %+v", run)
	}
}
