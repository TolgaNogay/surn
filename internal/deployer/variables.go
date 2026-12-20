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

func (d *Deployer) sealVariables(appID int64, list []project.AppVariable) ([]store.AppVariable, error) {
	sealed := make([]store.AppVariable, len(list))
	for i, v := range list {
		data, err := auth.Seal(d.dataDir, variableLabel(appID, v.Name), []byte(v.Value))
		if err != nil {
			return nil, err
		}
		sealed[i] = store.AppVariable{
			Name:      v.Name,
			Sealed:    data,
			Buildtime: v.Buildtime,
			Runtime:   v.Runtime,
			Literal:   v.Literal,
		}
	}
	return sealed, nil
}

// SetVariables adds variables or replaces their values. The app gets them with its next deployment.
func (d *Deployer) SetVariables(ctx context.Context, appID int64, list []project.Variable) error {
	rich := make([]project.AppVariable, len(list))
	for i, v := range list {
		rich[i] = project.AppVariable{Variable: v, Runtime: true}
	}
	return d.SetAppVariables(ctx, appID, rich)
}

// SetAppVariables adds or updates variables with their buildtime/runtime/literal flags.
func (d *Deployer) SetAppVariables(ctx context.Context, appID int64, list []project.AppVariable) error {
	sealed, err := d.sealVariables(appID, list)
	if err != nil {
		return err
	}
	return d.store.SetAppVariables(ctx, appID, sealed)
}

// ReplaceAppVariables replaces all variables of an app in the given order.
func (d *Deployer) ReplaceAppVariables(ctx context.Context, appID int64, list []project.AppVariable) error {
	sealed, err := d.sealVariables(appID, list)
	if err != nil {
		return err
	}
	return d.store.ReplaceAppVariables(ctx, appID, sealed)
}

// AppVariables returns decrypted variables of an app in its configured order.
func (d *Deployer) AppVariables(ctx context.Context, appID int64) ([]project.AppVariable, error) {
	list, err := d.store.AppVariables(ctx, appID)
	if err != nil {
		return nil, err
	}
	out := make([]project.AppVariable, len(list))
	for i, v := range list {
		plain, err := auth.Unseal(d.dataDir, variableLabel(appID, v.Name), v.Sealed)
		if err != nil {
			return nil, fmt.Errorf("open the variable %s: %w", v.Name, err)
		}
		out[i] = project.AppVariable{
			Variable:  project.Variable{Name: v.Name, Value: string(plain)},
			Buildtime: v.Buildtime,
			Runtime:   v.Runtime,
			Literal:   v.Literal,
		}
	}
	return out, nil
}

// Variables returns runtime variables of an app with their values.
func (d *Deployer) Variables(ctx context.Context, appID int64) (map[string]string, error) {
	list, err := d.AppVariables(ctx, appID)
	if err != nil {
		return nil, err
	}
	values := make(map[string]string, len(list))
	for _, v := range list {
		if v.Runtime {
			values[v.Name] = v.Value
		}
	}
	return values, nil
}

func sharedVariableLabel(scope string, projectID int64, name string) string {
	if scope != "project" {
		projectID = 0
	}
	return fmt.Sprintf("sharedvar:%s:%d:%s", scope, projectID, name)
}

// SharedVariables returns decrypted global or project-level shared variables.
func (d *Deployer) SharedVariables(ctx context.Context, scope string, projectID int64) ([]project.AppVariable, error) {
	list, err := d.store.SharedVariables(ctx, scope, projectID)
	if err != nil {
		return nil, err
	}
	out := make([]project.AppVariable, len(list))
	for i, v := range list {
		plain, err := auth.Unseal(d.dataDir, sharedVariableLabel(scope, projectID, v.Name), v.Sealed)
		if err != nil {
			return nil, fmt.Errorf("open the shared variable %s: %w", v.Name, err)
		}
		out[i] = project.AppVariable{
			Variable:  project.Variable{Name: v.Name, Value: string(plain)},
			Buildtime: v.Buildtime,
			Runtime:   v.Runtime,
			Literal:   v.Literal,
		}
	}
	return out, nil
}

// SetSharedVariables adds or updates encrypted global or project-level shared variables.
func (d *Deployer) SetSharedVariables(ctx context.Context, scope string, projectID int64, list []project.AppVariable) error {
	sealed := make([]store.SharedVariable, len(list))
	for i, v := range list {
		data, err := auth.Seal(d.dataDir, sharedVariableLabel(scope, projectID, v.Name), []byte(v.Value))
		if err != nil {
			return err
		}
		sealed[i] = store.SharedVariable{
			Name:      v.Name,
			Sealed:    data,
			Buildtime: v.Buildtime,
			Runtime:   v.Runtime,
			Literal:   v.Literal,
		}
	}
	return d.store.UpsertSharedVariables(ctx, scope, projectID, sealed)
}

// EffectiveVariables merges global -> project -> app variables, keeping app overrides on top.
func (d *Deployer) EffectiveVariables(ctx context.Context, appID, projectID int64) ([]project.AppVariable, error) {
	globalVars, err := d.SharedVariables(ctx, "global", 0)
	if err != nil {
		return nil, err
	}
	var projectVars []project.AppVariable
	if projectID > 0 {
		projectVars, err = d.SharedVariables(ctx, "project", projectID)
		if err != nil {
			return nil, err
		}
	}
	appVars, err := d.AppVariables(ctx, appID)
	if err != nil {
		return nil, err
	}
	merged := make([]project.AppVariable, 0, len(globalVars)+len(projectVars)+len(appVars))
	pos := map[string]int{}
	add := func(list []project.AppVariable) {
		for _, v := range list {
			if idx, ok := pos[v.Name]; ok {
				merged[idx] = v
			} else {
				pos[v.Name] = len(merged)
				merged = append(merged, v)
			}
		}
	}
	add(globalVars)
	add(projectVars)
	add(appVars)
	return merged, nil
}
