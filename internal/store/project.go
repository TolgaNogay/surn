package store

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"surn/internal/project"
)

type Project struct {
	ID           int64         `json:"id"`
	Name         string        `json:"name"`
	Description  string        `json:"description"`
	Icon         string        `json:"icon"`
	CreatedAt    int64         `json:"createdAt"` // Unix seconds
	Environments []Environment `json:"environments"`
	Resources    int           `json:"resources"`
}

type Environment struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type App struct {
	ID            int64  `json:"id"`
	EnvironmentID int64  `json:"environmentId"`
	Environment   string `json:"-"`
	project.App
	ProjectID     int64   `json:"-"`
	Live          int64   `json:"-"` // the deployment that should be running, or 0
	Latest        Status  `json:"-"` // of the newest deployment, or empty
	HealthPath    string  `json:"healthPath"`
	HealthTimeout int     `json:"healthTimeout"`
	MemoryMB      int     `json:"memoryMb"`
	CPUs          float64 `json:"cpus"`
	PidsLimit     int     `json:"pidsLimit"`
}

const selectApp = `
	SELECT a.id, a.environment_id, e.name, e.project_id, a.name, a.description, a.repo, a.branch, a.domain, a.port, a.ssh_key_id, a.server_id,
		a.kind, a.source_type, a.template_id, a.image, a.compose_yaml, a.command, a.primary_service, a.health_mode,
		a.health_path, a.health_timeout, a.memory_mb, a.cpus, a.pids_limit,
		coalesce((SELECT id FROM deployment WHERE app_id = a.id AND status = 'live'), 0),
		coalesce((SELECT status FROM deployment WHERE app_id = a.id ORDER BY id DESC LIMIT 1), '')
	FROM app a JOIN environment e ON e.id = a.environment_id `

func scanApp(row interface{ Scan(...any) error }) (a App, err error) {
	err = row.Scan(&a.ID, &a.EnvironmentID, &a.Environment, &a.ProjectID, &a.Name, &a.Description, &a.Repo, &a.Branch, &a.Domain, &a.Port, &a.SSHKeyID, &a.ServerID,
		&a.Kind, &a.SourceType, &a.TemplateID, &a.Image, &a.ComposeYAML, &a.Command, &a.PrimaryService, &a.HealthMode,
		&a.HealthPath, &a.HealthTimeout, &a.MemoryMB, &a.CPUs, &a.PidsLimit, &a.Live, &a.Latest)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return a, err
}

// Alias is the name under which the other apps of the project reach it. Unlike the name
// of its container it stays the same, and it differs between environments.
func (a App) Alias() string { return a.Name + "." + a.Environment }

func (s *Store) App(ctx context.Context, id int64) (App, error) {
	return scanApp(s.db.QueryRowContext(ctx, selectApp+"WHERE a.id = ?", id))
}

// Projects lists all projects, oldest first, with their environments.
func (s *Store) Projects(ctx context.Context) ([]Project, error) {
	list := []Project{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		var p Project
		var e Environment
		var apps int
		if err := rows.Scan(&p.ID, &p.Name, &p.Description, &p.Icon, &p.CreatedAt, &e.ID, &e.Name, &apps); err != nil {
			return err
		}
		if len(list) == 0 || list[len(list)-1].ID != p.ID {
			list = append(list, p)
		}
		last := &list[len(list)-1]
		last.Environments = append(last.Environments, e)
		last.Resources += apps
		return nil
	}, `
		SELECT p.id, p.name, p.description, p.icon_id, p.created_at, e.id, e.name,
			(SELECT count(*) FROM app WHERE environment_id = e.id)
		FROM project p JOIN environment e ON e.project_id = p.id
		ORDER BY p.id, e.id`)
	return list, err
}

// ProjectIcon returns the saved icon bytes for one project, or ErrNotFound if unset.
func (s *Store) ProjectIcon(ctx context.Context, id int64) ([]byte, error) {
	var icon []byte
	err := s.db.QueryRowContext(ctx, `SELECT icon FROM project WHERE id = ?`, id).Scan(&icon)
	if errors.Is(err, sql.ErrNoRows) || len(icon) == 0 {
		return nil, ErrNotFound
	}
	return icon, err
}

// SetProjectIcon updates or clears a project's icon bytes and cache-busting icon ID.
func (s *Store) SetProjectIcon(ctx context.Context, id int64, iconID string, data []byte) error {
	return s.change(ctx, `UPDATE project SET icon_id = ?, icon = ? WHERE id = ?`, iconID, data, id)
}

// CreateProject also creates its first environment, as a project always has one.
func (s *Store) CreateProject(ctx context.Context, name, description string) (Project, error) {
	p := Project{Name: name, Description: description, CreatedAt: time.Now().Unix(), Environments: []Environment{{Name: "production"}}}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		var err error
		if p.ID, err = insert(ctx, tx, "INSERT INTO project (name, description, created_at) VALUES (?, ?, ?)",
			name, description, p.CreatedAt); err != nil {
			return err
		}
		e := &p.Environments[0]
		e.ID, err = insert(ctx, tx, "INSERT INTO environment (project_id, name) VALUES (?, ?)", p.ID, e.Name)
		return err
	})
	return p, err
}

func (s *Store) UpdateProject(ctx context.Context, id int64, name, description string) error {
	return s.change(ctx, "UPDATE project SET name = ?, description = ? WHERE id = ?", name, description, id)
}

// DeleteProject returns ErrNotEmpty while any environment still has an app.
func (s *Store) DeleteProject(ctx context.Context, id int64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		if err := s.remove(ctx, tx, "DELETE FROM project WHERE id = ?", id); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM shared_variable WHERE scope = 'project' AND project_id = ?", id)
		return err
	})
}

func (s *Store) CreateEnvironment(ctx context.Context, projectID int64, name string) (Environment, error) {
	id, err := insert(ctx, s.db, "INSERT INTO environment (project_id, name) VALUES (?, ?)", projectID, name)
	return Environment{ID: id, Name: name}, err
}

func (s *Store) RenameEnvironment(ctx context.Context, id int64, name string) error {
	return s.change(ctx, "UPDATE environment SET name = ? WHERE id = ?", name, id)
}

// DeleteEnvironment returns ErrNotEmpty while it has an app, and ErrLastEnvironment for the only one.
func (s *Store) DeleteEnvironment(ctx context.Context, id int64) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var siblings int
		err := tx.QueryRowContext(ctx,
			"SELECT count(*) FROM environment WHERE project_id = (SELECT project_id FROM environment WHERE id = ?)", id).Scan(&siblings)
		if err != nil {
			return err
		}
		if siblings == 1 {
			return ErrLastEnvironment
		}
		return s.remove(ctx, tx, "DELETE FROM environment WHERE id = ?", id)
	})
}

// Apps lists the apps of an environment, oldest first.
func (s *Store) Apps(ctx context.Context, environmentID int64) ([]App, error) {
	var exists bool
	if err := s.db.QueryRowContext(ctx, "SELECT EXISTS (SELECT 1 FROM environment WHERE id = ?)", environmentID).Scan(&exists); err != nil {
		return nil, err
	}
	if !exists {
		return nil, ErrNotFound
	}
	list := []App{}
	err := s.eachRow(ctx, func(rows *sql.Rows) error {
		a, err := scanApp(rows)
		list = append(list, a)
		return err
	}, selectApp+"WHERE a.environment_id = ? ORDER BY a.id", environmentID)
	return list, err
}

func (s *Store) CreateApp(ctx context.Context, environmentID int64, a project.App) (App, error) {
	id, err := insert(ctx, s.db,
		`INSERT INTO app (environment_id, name, description, repo, branch, domain, port, ssh_key_id, server_id,
			kind, source_type, template_id, image, compose_yaml, command, primary_service, health_mode)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		environmentID, a.Name, a.Description, a.Repo, a.Branch, a.Domain, a.Port, a.SSHKeyID, a.ServerID,
		a.Kind, a.SourceType, a.TemplateID, a.Image, a.ComposeYAML, a.Command, a.PrimaryService, a.HealthMode)
	if err != nil {
		return App{}, err
	}
	return s.App(ctx, id)
}

func (s *Store) UpdateApp(ctx context.Context, id int64, a project.App) error {
	return s.change(ctx,
		`UPDATE app SET name = ?, description = ?, repo = ?, branch = ?, domain = ?, port = ?, ssh_key_id = ?, server_id = ?,
			kind = ?, source_type = ?, template_id = ?, image = ?, compose_yaml = ?, command = ?, primary_service = ?, health_mode = ?
		WHERE id = ?`,
		a.Name, a.Description, a.Repo, a.Branch, a.Domain, a.Port, a.SSHKeyID, a.ServerID,
		a.Kind, a.SourceType, a.TemplateID, a.Image, a.ComposeYAML, a.Command, a.PrimaryService, a.HealthMode, id)
}

func (s *Store) DeleteApp(ctx context.Context, id int64) error {
	return s.remove(ctx, s.db, "DELETE FROM app WHERE id = ?", id)
}

type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

func insert(ctx context.Context, db execer, query string, args ...any) (int64, error) {
	res, err := db.ExecContext(ctx, query, args...)
	if err != nil {
		return 0, writeError(err, ErrNotFound) // what the new row belongs to is gone
	}
	return res.LastInsertId()
}

func (s *Store) change(ctx context.Context, query string, args ...any) error {
	res, err := s.db.ExecContext(ctx, query, args...)
	return requireRow(res, writeError(err, ErrNotFound), ErrNotFound)
}

func (s *Store) remove(ctx context.Context, db execer, query string, id int64) error {
	res, err := db.ExecContext(ctx, query, id)
	return requireRow(res, writeError(err, ErrNotEmpty), ErrNotFound)
}

// writeError names the rule of the schema that a change broke. What a broken
// reference means depends on the change, so the caller says it.
func writeError(err, reference error) error {
	var e *sqlite.Error
	if !errors.As(err, &e) {
		return err
	}
	switch e.Code() {
	case sqlite3.SQLITE_CONSTRAINT_UNIQUE:
		if strings.Contains(e.Error(), "app.domain") || strings.Contains(e.Error(), "domain_route.host") {
			return ErrDomainTaken
		}
		if strings.Contains(e.Error(), "app_volume.mount_path") {
			return ErrMountPathTaken
		}
		return ErrNameTaken
	case sqlite3.SQLITE_CONSTRAINT_FOREIGNKEY, sqlite3.SQLITE_CONSTRAINT_TRIGGER:
		return reference
	}
	return err
}

func (s *Store) eachRow(ctx context.Context, scan func(*sql.Rows) error, query string, args ...any) error {
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		if err := scan(rows); err != nil {
			return err
		}
	}
	return rows.Err()
}
