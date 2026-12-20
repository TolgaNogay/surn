package store

import (
	"context"
	"database/sql"
)

// Negative readings mean unavailable. NULL keeps them out of averages.
type Sample struct {
	At                                  int64
	CPU, RAM, Disk, Rx, Tx, Read, Write float64
}

func (s *Store) SaveSample(ctx context.Context, p Sample) error {
	_, err := s.db.ExecContext(ctx, `INSERT OR REPLACE INTO host_sample VALUES(?,nullif(?,-1),nullif(?,-1),nullif(?,-1),nullif(?,-1),nullif(?,-1),nullif(?,-1),nullif(?,-1))`, p.At, p.CPU, p.RAM, p.Disk, p.Rx, p.Tx, p.Read, p.Write)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, "DELETE FROM host_sample WHERE at < ?", p.At-7*86400)
	return err
}

func (s *Store) Samples(ctx context.Context, from, step int64) ([]Sample, error) {
	list := []Sample{}
	err := s.eachRow(ctx, func(row *sql.Rows) error {
		var p Sample
		if err := row.Scan(&p.At, &p.CPU, &p.RAM, &p.Disk, &p.Rx, &p.Tx, &p.Read, &p.Write); err != nil {
			return err
		}
		list = append(list, p)
		return nil
	}, `SELECT max(at),coalesce(avg(cpu),-1),coalesce(avg(ram),-1),coalesce(avg(disk),-1),
 coalesce(avg(rx),-1),coalesce(avg(tx),-1),coalesce(avg(reading),-1),coalesce(avg(writing),-1)
 FROM host_sample WHERE at>=? GROUP BY at/? ORDER BY max(at)`, from, step)
	return list, err
}

func (s *Store) LiveApps(ctx context.Context) ([]RecentDeployment, error) {
	list := []RecentDeployment{}
	err := s.eachRow(ctx, func(row *sql.Rows) error {
		var d RecentDeployment
		if err := row.Scan(&d.ID, &d.AppID, &d.App, &d.Environment, &d.Project); err != nil {
			return err
		}
		list = append(list, d)
		return nil
	}, `SELECT d.id,a.id,a.name,e.name,p.name FROM deployment d JOIN app a ON d.app_id=a.id
 JOIN environment e ON e.id=a.environment_id JOIN project p ON p.id=e.project_id WHERE d.status='live' ORDER BY d.id DESC`)
	return list, err
}
