package deployer

import (
	"bytes"
	"context"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"surn/internal/backup"
	"surn/internal/store"
)

// Keep output bounded while allowing the command to finish after the log fills.
type taskOutput struct {
	mu        sync.Mutex
	data      bytes.Buffer
	truncated bool
}

func (w *taskOutput) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	n := min(len(p), max(0, (32<<10)-w.data.Len()))
	w.data.Write(p[:n])
	w.truncated = w.truncated || n < len(p)
	return len(p), nil
}

func (d *Deployer) ExecuteAppTask(ctx context.Context, appID, id, slot, revision int64) (store.AppTaskRun, error) {
	select {
	case d.taskSlots <- struct{}{}:
		defer func() { <-d.taskSlots }()
	default:
		return store.AppTaskRun{}, store.ErrTaskBusy
	}
	task, run, err := d.store.StartAppTask(ctx, appID, id, slot, revision)
	if err != nil {
		return run, err
	}
	limited, cancel := context.WithTimeout(ctx, time.Duration(task.TimeoutSec)*time.Second)
	defer cancel()
	var output taskOutput
	app, err := d.store.App(limited, appID)
	if err == nil && (app.ServerID != 0 || app.SourceType == "compose") {
		err = errors.New("unsupported application")
	}
	var secretValues []string
	if err == nil {
		vars, varsErr := d.EffectiveVariables(limited, appID, app.ProjectID)
		err = varsErr
		for _, v := range vars {
			secretValues = append(secretValues, v.Value)
		}
	}
	if err == nil {
		if app.Live == 0 {
			err = ErrNotDeployed
		} else {
			state, stateErr := d.engine.State(limited, app.Live)
			err = stateErr
			if err == nil && !state.Running {
				err = ErrNotDeployed
			}
			if err == nil {
				err = d.store.SetAppTaskDeployment(limited, run.ID, app.Live)
				if err == nil {
					err = d.engine.ExecTask(limited, app.Live, run.ID, task.Command, &output)
				}
			}
		}
	}
	run.Status = "succeeded"
	if err != nil {
		run.Status = "failed"
		run.Problem = "task_failed"
		if errors.Is(err, ErrNotDeployed) {
			run.Problem = "not_deployed"
		}
		if limited.Err() != nil {
			run.Problem = "task_timeout"
		}
		if ctx.Err() != nil {
			run.Problem = "task_interrupted"
		}
	}
	raw := output.data.String()
	if output.truncated {
		raw = raw[:strings.LastIndexByte(raw, '\n')+1] + "\n…\n"
	}
	run.Output = maskSecrets(strings.ToValidUTF8(escapes.ReplaceAllString(raw, ""), "�"), prepareSecrets(secretValues))
	run.FinishedAt = time.Now().Unix()
	saveCtx, done := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer done()
	if saveErr := d.store.FinishAppTask(saveCtx, run); saveErr != nil {
		return run, saveErr
	}
	return run, nil
}

func (d *Deployer) runTasks(ctx context.Context) {
	var workers sync.WaitGroup
	defer workers.Wait()
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		pending := d.interruptedTasks[:0]
		for _, run := range d.interruptedTasks {
			if run.DeploymentID != 0 {
				limited, cancel := context.WithTimeout(ctx, 15*time.Second)
				err := d.engine.StopTask(limited, run.DeploymentID, run.ID)
				cancel()
				if err != nil {
					pending = append(pending, run)
					continue
				}
			}
			run.Status = "failed"
			run.Problem = "task_interrupted"
			if err := d.store.FinishAppTask(ctx, run); err != nil {
				pending = append(pending, run)
			}
		}
		d.interruptedTasks = pending
		now := time.Now()
		slot := now.UTC().Truncate(time.Minute).Unix()
		tasks, err := d.store.DueAppTasks(ctx)
		if err != nil && ctx.Err() == nil {
			log.Printf("scheduled tasks: %v", err)
		}
		for _, task := range tasks {
			location, err := time.LoadLocation(task.Timezone)
			if err != nil {
				continue
			}
			due, err := backup.CronMatches(task.Cron, now.In(location))
			if err != nil || !due || task.LastSlot >= slot {
				continue
			}
			workers.Add(1)
			go func() {
				defer workers.Done()
				if _, err := d.ExecuteAppTask(ctx, task.AppID, task.ID, slot, task.Revision); err != nil && !errors.Is(err, store.ErrTaskBusy) && ctx.Err() == nil {
					log.Printf("task %d: %v", task.ID, err)
				}
			}()
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
