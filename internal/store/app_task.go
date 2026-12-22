package store

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

var ErrTaskBusy = errors.New("task is running or has already been claimed")

type AppTask struct {
	ID         int64  `json:"id"`
	AppID      int64  `json:"appId"`
	Name       string `json:"name"`
	Command    string `json:"command"`
	Cron       string `json:"cron"`
	Timezone   string `json:"timezone"`
	TimeoutSec int    `json:"timeoutSec"`
	Enabled    bool   `json:"enabled"`
	LastSlot   int64  `json:"-"`
	Revision   int64  `json:"-"`
}
type AppTaskRun struct {
	ID           int64  `json:"id"`
	TaskID       int64  `json:"taskId"`
	Status       string `json:"status"`
	Output       string `json:"output"`
	Problem      string `json:"problem"`
	StartedAt    int64  `json:"startedAt"`
	FinishedAt   int64  `json:"finishedAt"`
	DeploymentID int64  `json:"-"`
}

const taskColumns = "id, app_id, name, command, cron, timezone, timeout_sec, enabled, last_slot, revision"

func scanAppTask(row interface{ Scan(...any) error }) (v AppTask, err error) {
	err = row.Scan(&v.ID, &v.AppID, &v.Name, &v.Command, &v.Cron, &v.Timezone, &v.TimeoutSec, &v.Enabled, &v.LastSlot, &v.Revision)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return
}
func (s *Store) AppTasks(ctx context.Context, appID int64) ([]AppTask, error) {
	if _, err := s.App(ctx, appID); err != nil {
		return nil, err
	}
	return s.appTasks(ctx, "WHERE app_id = ?", appID)
}
func (s *Store) DueAppTasks(ctx context.Context) ([]AppTask, error) {
	return s.appTasks(ctx, "WHERE enabled = 1")
}
func (s *Store) appTasks(ctx context.Context, where string, args ...any) ([]AppTask, error) {
	list := []AppTask{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		v, err := scanAppTask(rows)
		if err == nil {
			list = append(list, v)
		}
		return err
	}, "SELECT "+taskColumns+" FROM app_task "+where+" ORDER BY id", args...)
	return list, err
}
func (s *Store) SaveAppTask(ctx context.Context, v AppTask) (AppTask, error) {
	if v.ID == 0 {
		id, err := insert(ctx, s.db, "INSERT INTO app_task (app_id,name,command,cron,timezone,timeout_sec,enabled) VALUES (?,?,?,?,?,?,?)", v.AppID, v.Name, v.Command, v.Cron, v.Timezone, v.TimeoutSec, v.Enabled)
		v.ID = id
		return v, err
	}
	err := s.change(ctx, "UPDATE app_task SET name=?,command=?,cron=?,timezone=?,timeout_sec=?,enabled=?,revision=revision+1 WHERE app_id=? AND id=?", v.Name, v.Command, v.Cron, v.Timezone, v.TimeoutSec, v.Enabled, v.AppID, v.ID)
	return v, err
}
func (s *Store) DeleteAppTask(ctx context.Context, appID, id int64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var running bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM app_task_run r JOIN app_task t ON t.id=r.task_id WHERE t.app_id=? AND t.id=? AND r.status='running')", appID, id).Scan(&running); err != nil {
			return err
		}
		if running {
			return ErrTaskBusy
		}
		result, err := tx.ExecContext(ctx, "DELETE FROM app_task WHERE app_id=? AND id=?", appID, id)
		return requireRow(result, err, ErrNotFound)
	})
}
func (s *Store) AppTaskRuns(ctx context.Context, appID int64) ([]AppTaskRun, error) {
	list := []AppTaskRun{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var v AppTaskRun
		err := rows.Scan(&v.ID, &v.TaskID, &v.Status, &v.Output, &v.Problem, &v.StartedAt, &v.FinishedAt)
		list = append(list, v)
		return err
	}, "SELECT r.id,r.task_id,r.status,r.output,r.problem,r.started_at,r.finished_at FROM app_task_run r JOIN app_task t ON t.id=r.task_id WHERE t.app_id=? ORDER BY r.id DESC LIMIT 50", appID)
	return list, err
}

// slot/revision are zero for manual runs; scheduled runs claim each UTC minute once.
func (s *Store) StartAppTask(ctx context.Context, appID, id, slot, revision int64) (task AppTask, run AppTaskRun, err error) {
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		var err error
		task, err = scanAppTask(tx.QueryRowContext(ctx, "SELECT "+taskColumns+" FROM app_task WHERE app_id=? AND id=?", appID, id))
		if err != nil {
			return err
		}
		if slot > 0 && (!task.Enabled || task.LastSlot >= slot || task.Revision != revision) {
			return ErrTaskBusy
		}
		var active bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM app_task_run WHERE task_id=? AND status='running')", id).Scan(&active); err != nil {
			return err
		}
		if active {
			return ErrTaskBusy
		}
		run = AppTaskRun{TaskID: id, Status: "running", StartedAt: time.Now().Unix()}
		run.ID, err = insert(ctx, tx, "INSERT INTO app_task_run(task_id,status,started_at) VALUES (?,'running',?)", id, run.StartedAt)
		if err != nil {
			return err
		}
		if slot > 0 {
			_, err = tx.ExecContext(ctx, "UPDATE app_task SET last_slot=? WHERE id=?", slot, id)
		}
		return err
	})
	return
}
func (s *Store) FinishAppTask(ctx context.Context, run AppTaskRun) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "UPDATE app_task_run SET status=?,output=?,problem=?,finished_at=? WHERE id=?", run.Status, run.Output, run.Problem, time.Now().Unix(), run.ID); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM app_task_run WHERE task_id=? AND id NOT IN (SELECT id FROM app_task_run WHERE task_id=? ORDER BY id DESC LIMIT 50)", run.TaskID, run.TaskID)
		return err
	})
}
func (s *Store) RunningAppTasks(ctx context.Context) ([]AppTaskRun, error) {
	list := []AppTaskRun{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var r AppTaskRun
		err := rows.Scan(&r.ID, &r.TaskID, &r.DeploymentID)
		list = append(list, r)
		return err
	}, "SELECT id,task_id,deployment_id FROM app_task_run WHERE status='running'")
	return list, err
}

func (s *Store) SetAppTaskDeployment(ctx context.Context, id, deployment int64) error {
	return s.change(ctx, "UPDATE app_task_run SET deployment_id=? WHERE id=? AND status='running'", deployment, id)
}
