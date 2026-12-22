// Package store keeps all panel state in a single SQLite file.
package store

import (
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

// schemaVersion is the number of the last file in schema/. A released file never
// changes: every database runs the ones it has not seen yet, in order.
const schemaVersion = 34

//go:embed schema/*.sql
var schema embed.FS

var (
	ErrNotFound        = errors.New("not found")
	ErrAdminExists     = errors.New("admin already exists")
	ErrTwoFactorOn     = errors.New("two-factor login is already on")
	ErrNameTaken       = errors.New("name is already used")
	ErrDomainTaken     = errors.New("domain is already used")
	ErrNotEmpty        = errors.New("still has apps")
	ErrLastEnvironment = errors.New("a project needs an environment")
	ErrCannotRollback  = errors.New("cannot roll back to this deployment")
	ErrMountPathTaken  = errors.New("mount path is already used")
	ErrSSHKeyInUse     = errors.New("ssh key is used by an application")
)

type Store struct{ db *sql.DB }

// Open opens the database at path, creating it if needed.
func Open(path string) (*Store, error) {
	path, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	// Create the file ourselves so it is never readable by others.
	// SQLite gives the WAL files the same mode.
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	f.Close()

	dsn := url.URL{Scheme: "file", Path: path, RawQuery: url.Values{
		"_pragma": {"busy_timeout(5000)", "journal_mode(WAL)", "foreign_keys(ON)"},
		"_txlock": {"immediate"},
	}.Encode()}
	db, err := sql.Open("sqlite", dsn.String())
	if err != nil {
		return nil, err
	}
	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	return &Store{db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

func migrate(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	switch {
	case version == schemaVersion:
		return nil
	case version > schemaVersion:
		return fmt.Errorf("schema version %d is newer than this program supports (%d)", version, schemaVersion)
	}
	for v := version + 1; v <= schemaVersion; v++ {
		step, err := schema.ReadFile(fmt.Sprintf("schema/%d.sql", v))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(string(step)); err != nil {
			return fmt.Errorf("schema %d: %w", v, err)
		}
	}
	if _, err := tx.Exec(fmt.Sprintf("PRAGMA user_version = %d", schemaVersion)); err != nil {
		return err
	}
	return tx.Commit()
}
