package deployer

import (
	"context"
	"fmt"

	"surn/internal/auth"
	"surn/internal/project"
	"surn/internal/store"
)

// The label ties a value to its place, so that it cannot be moved to another app or name.
func variableLabel(appID int64, name string) string {
	return fmt.Sprintf("variable:%d:%s", appID, name)
}

// SetVariables adds variables or replaces their values. The app gets them with its next deployment.
func (d *Deployer) SetVariables(ctx context.Context, appID int64, list []project.Variable) error {
	sealed := make([]store.Variable, len(list))
	for i, v := range list {
		data, err := auth.Seal(d.dataDir, variableLabel(appID, v.Name), []byte(v.Value))
		if err != nil {
			return err
		}
		sealed[i] = store.Variable{Name: v.Name, Sealed: data}
	}
	return d.store.SetVariables(ctx, appID, sealed)
}

// Variables returns those of an app with their values.
func (d *Deployer) Variables(ctx context.Context, appID int64) (map[string]string, error) {
	list, err := d.store.Variables(ctx, appID)
	if err != nil {
		return nil, err
	}
	values := make(map[string]string, len(list))
	for _, v := range list {
		plain, err := auth.Unseal(d.dataDir, variableLabel(appID, v.Name), v.Sealed)
		if err != nil {
			return nil, fmt.Errorf("open the variable %s: %w", v.Name, err)
		}
		values[v.Name] = string(plain)
	}
	return values, nil
}
