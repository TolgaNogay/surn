package store

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"surn/internal/problem"
)

type Status string

const (
	Queued     Status = "queued"
	Building   Status = "building"
	Starting   Status = "starting"
	Live       Status = "live"
	Failed     Status = "failed"
	Cancelled  Status = "cancelled"
	Superseded Status = "superseded" // was live, until a newer one
)

// Deployment is one attempt to put a commit of an app online.
type Deployment struct {
	ID           int64        `json:"id"`
	AppID        int64        `json:"appId"`
	Status       Status       `json:"status"`
	Commit       string       `json:"commit"`
	Message      string       `json:"message"`
	TargetCommit string       `json:"-"` // pinned commit when rolling back
	RollbackFrom int64        `json:"rollbackFrom,omitempty"`
	Problem      problem.Code `json:"problem"` // why it failed, or empty
	CreatedAt    int64        `json:"createdAt"`
	FinishedAt   int64        `json:"finishedAt"` // 0 while it runs
}

const deploymentColumns = "id, app_id, status, commit_hash, commit_message, target_commit, rollback_from, problem, created_at, finished_at"

func scanDeployment(row interface{ Scan(...any) error }) (d Deployment, err error) {
	err = row.Scan(&d.ID, &d.AppID, &d.Status, &d.Commit, &d.Message, &d.TargetCommit, &d.RollbackFrom, &d.Problem, &d.CreatedAt, &d.FinishedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return d, err
}

func (s *Store) InstanceID(ctx context.Context) (id string, err error) {
	err = s.db.QueryRowContext(ctx, "SELECT id FROM instance").Scan(&id)
	return id, err
}

// CreateDeployment puts one in the queue. It takes the place of one that still waits.
func (s *Store) CreateDeployment(ctx context.Context, appID int64) (Deployment, error) {
	d := Deployment{AppID: appID, Status: Queued, CreatedAt: time.Now().Unix()}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, "UPDATE deployment SET status = ?, finished_at = ? WHERE app_id = ? AND status = ?",
			Cancelled, d.CreatedAt, appID, Queued)
		if err != nil {
			return err
		}
		d.ID, err = insert(ctx, tx, "INSERT INTO deployment (app_id, status, created_at) VALUES (?, ?, ?)", appID, d.Status, d.CreatedAt)
		return err
	})
	return d, err
}

// CreateRollbackDeployment queues a new deployment pinned to a previously live deployment's commit.
func (s *Store) CreateRollbackDeployment(ctx context.Context, appID, targetID int64) (Deployment, error) {
	var created Deployment
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		target, err := scanDeployment(tx.QueryRowContext(ctx,
			"SELECT "+deploymentColumns+" FROM deployment WHERE id = ? AND app_id = ?", targetID, appID))
		if err != nil {
			return err
		}
		if target.Status != Superseded || target.Commit == "" {
			return ErrCannotRollback
		}
		now := time.Now().Unix()
		if _, err := tx.ExecContext(ctx, "UPDATE deployment SET status = ?, finished_at = ? WHERE app_id = ? AND status = ?",
			Cancelled, now, appID, Queued); err != nil {
			return err
		}
		id, err := insert(ctx, tx, `
			INSERT INTO deployment (app_id, status, commit_hash, commit_message, target_commit, rollback_from, created_at)
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
			appID, Queued, target.Commit, target.Message, target.Commit, target.ID, now)
		if err != nil {
			return err
		}
		created = Deployment{
			ID:           id,
			AppID:        appID,
			Status:       Queued,
			Commit:       target.Commit,
			Message:      target.Message,
			TargetCommit: target.Commit,
			RollbackFrom: target.ID,
			CreatedAt:    now,
		}
		return nil
	})
	return created, err
}

// ClaimDeployment takes the oldest one from the queue and marks it as building.
func (s *Store) ClaimDeployment(ctx context.Context) (Deployment, error) {
	return scanDeployment(s.db.QueryRowContext(ctx, `
		UPDATE deployment SET status = ? WHERE id = (SELECT min(id) FROM deployment WHERE status = ?)
		RETURNING `+deploymentColumns, Building, Queued))
}

// CancelQueued reports false if the deployment is not waiting.
func (s *Store) CancelQueued(ctx context.Context, id int64) (bool, error) {
	return s.changesRow(ctx, "UPDATE deployment SET status = ?, finished_at = ? WHERE id = ? AND status = ?",
		Cancelled, time.Now().Unix(), id, Queued)
}

func (s *Store) SetStatus(ctx context.Context, id int64, status Status) error {
	return s.change(ctx, "UPDATE deployment SET status = ? WHERE id = ?", status, id)
}

func (s *Store) SetCommit(ctx context.Context, id int64, commit, message string) error {
	return s.change(ctx, "UPDATE deployment SET commit_hash = ?, commit_message = ? WHERE id = ?", commit, message, id)
}

// Finish ends a deployment that did not go live.
func (s *Store) Finish(ctx context.Context, id int64, status Status, why problem.Code) error {
	return s.change(ctx, "UPDATE deployment SET status = ?, problem = ?, finished_at = ? WHERE id = ?", status, why, time.Now().Unix(), id)
}

// FailInterrupted ends what was running when the panel stopped.
func (s *Store) FailInterrupted(ctx context.Context, why problem.Code) error {
	_, err := s.db.ExecContext(ctx, "UPDATE deployment SET status = ?, problem = ?, finished_at = ? WHERE status IN (?, ?)",
		Failed, why, time.Now().Unix(), Building, Starting)
	return err
}

// Promote makes a deployment the live one of its app. ErrNotFound means that the app is gone.
func (s *Store) Promote(ctx context.Context, id int64, port int) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		// First, as an app has at most one live deployment at any moment.
		_, err := tx.ExecContext(ctx, `
			UPDATE deployment SET status = ? WHERE status = ? AND app_id = (SELECT app_id FROM deployment WHERE id = ?)`, Superseded, Live, id)
		if err != nil {
			return err
		}
		res, err := tx.ExecContext(ctx, "UPDATE deployment SET status = ?, port = ?, finished_at = ? WHERE id = ?", Live, port, time.Now().Unix(), id)
		return requireRow(res, err, ErrNotFound)
	})
}

func (s *Store) Deployment(ctx context.Context, id int64) (Deployment, error) {
	return scanDeployment(s.db.QueryRowContext(ctx, "SELECT "+deploymentColumns+" FROM deployment WHERE id = ?", id))
}

// Deployments lists those of an app, newest first.
func (s *Store) Deployments(ctx context.Context, appID int64) ([]Deployment, error) {
	list := []Deployment{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		d, err := scanDeployment(rows)
		list = append(list, d)
		return err
	}, "SELECT "+deploymentColumns+" FROM deployment WHERE app_id = ? ORDER BY id DESC", appID)
	return list, err
}

// RecentDeployment also says where it belongs.
type RecentDeployment struct {
	Deployment
	App         string `json:"app"`
	Project     string `json:"project"`
	Environment string `json:"environment"`
}

// RecentDeployments lists the newest ones of all apps.
func (s *Store) RecentDeployments(ctx context.Context, limit int) ([]RecentDeployment, error) {
	list := []RecentDeployment{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var d RecentDeployment
		err := rows.Scan(&d.ID, &d.AppID, &d.Status, &d.Commit, &d.Message, &d.RollbackFrom, &d.Problem, &d.CreatedAt, &d.FinishedAt, &d.App, &d.Project, &d.Environment)
		list = append(list, d)
		return err
	}, `SELECT d.id, d.app_id, d.status, d.commit_hash, d.commit_message, d.rollback_from, d.problem, d.created_at, d.finished_at, a.name, p.name, e.name
		FROM deployment d JOIN app a ON a.id = d.app_id JOIN environment e ON e.id = a.environment_id JOIN project p ON p.id = e.project_id
		ORDER BY d.id DESC LIMIT ?`, limit)
	return list, err
}

// PruneDeployments forgets all but the newest ones of an app and returns their ids.
// The live one stays, however old it is.
func (s *Store) PruneDeployments(ctx context.Context, appID int64, keep int) ([]int64, error) {
	var gone []int64
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var id int64
		err := rows.Scan(&id)
		gone = append(gone, id)
		return err
	}, `DELETE FROM deployment WHERE app_id = ?1 AND status IN ('failed', 'cancelled', 'superseded')
		AND id NOT IN (SELECT id FROM deployment WHERE app_id = ?1 ORDER BY id DESC LIMIT ?2) RETURNING id`, appID, keep)
	return gone, err
}

// LiveDeployment is what should be running, and where its visitors come in.
type LiveDeployment struct {
	ID, AppID, ProjectID int64
	ServerID             int64  // non-zero for apps deployed on a remote server
	Domain               string // empty without one
	Port                 int
}

func (s *Store) LiveDeployments(ctx context.Context) ([]LiveDeployment, error) {
	var list []LiveDeployment
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var d LiveDeployment
		err := rows.Scan(&d.ID, &d.AppID, &d.ProjectID, &d.ServerID, &d.Domain, &d.Port)
		list = append(list, d)
		return err
	}, `SELECT d.id, a.id, e.project_id, a.server_id, a.domain, d.port
		FROM deployment d JOIN app a ON a.id = d.app_id JOIN environment e ON e.id = a.environment_id
		WHERE d.status = 'live' ORDER BY a.id`)
	return list, err
}

// EverDeployed reports whether Docker can hold anything of this panel.
func (s *Store) EverDeployed(ctx context.Context) (ever bool, err error) {
	// The sequence remembers deployments of deleted apps too.
	err = s.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM sqlite_sequence WHERE name = 'deployment')").Scan(&ever)
	return ever, err
}
