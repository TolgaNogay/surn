package server

import (
	"net/http"
	"strconv"
	"strings"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

type tagResourceOption struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

type tagsOverviewResponse struct {
	Tags     []store.Tag         `json:"tags"`
	Projects []tagResourceOption `json:"projects"`
	Apps     []tagResourceOption `json:"apps"`
	Servers  []tagResourceOption `json:"servers"`
}

func cleanTagColor(color string) string {
	switch strings.TrimSpace(color) {
	case "slate", "blue", "emerald", "amber", "rose", "violet":
		return strings.TrimSpace(color)
	default:
		return "slate"
	}
}

func (s *server) tagsOverviewHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tags, err := s.store.Tags(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	projects, err := s.store.Projects(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}
	servers, err := s.store.RemoteServers(ctx)
	if err != nil {
		internalError(w, r, err)
		return
	}

	projOpts := make([]tagResourceOption, 0, len(projects))
	appOpts := []tagResourceOption{}
	for _, p := range projects {
		projOpts = append(projOpts, tagResourceOption{ID: p.ID, Name: p.Name})
		for _, env := range p.Environments {
			apps, err := s.store.Apps(ctx, env.ID)
			if err != nil {
				internalError(w, r, err)
				return
			}
			for _, a := range apps {
				appOpts = append(appOpts, tagResourceOption{ID: a.ID, Name: p.Name + " / " + a.Name})
			}
		}
	}
	srvOpts := make([]tagResourceOption, 0, len(servers))
	for _, sv := range servers {
		srvOpts = append(srvOpts, tagResourceOption{ID: sv.ID, Name: sv.Name})
	}

	writeJSON(w, http.StatusOK, tagsOverviewResponse{
		Tags:     tags,
		Projects: projOpts,
		Apps:     appOpts,
		Servers:  srvOpts,
	})
}

func (s *server) createTagHandler(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	tag, err := s.store.CreateTag(r.Context(), name, cleanTagColor(in.Color))
	if err == nil {
		s.audit(r, "tag.create", strconv.FormatInt(tag.ID, 10), tag.Name)
	}
	s.reply(w, r, http.StatusCreated, tag, err)
}

func (s *server) updateTagHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	var in struct {
		Name  string `json:"name"`
		Color string `json:"color"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	err := s.store.UpdateTag(r.Context(), id, name, cleanTagColor(in.Color))
	if err == nil {
		s.audit(r, "tag.update", strconv.FormatInt(id, 10), name)
	}
	s.done(w, r, err)
}

func (s *server) setTagResourcesHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	var in struct {
		Resources []store.TagResource `json:"resources"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	cleaned := make([]store.TagResource, 0, len(in.Resources))
	for _, res := range in.Resources {
		switch res.ResourceType {
		case "project", "app", "server":
			if res.ResourceID > 0 {
				cleaned = append(cleaned, res)
			}
		default:
			fieldError(w, "resources", problem.FormInvalid)
			return
		}
	}
	err := s.store.SetTagResources(r.Context(), id, cleaned)
	if err == nil {
		s.audit(r, "tag.assign", strconv.FormatInt(id, 10), strconv.Itoa(len(cleaned)))
	}
	s.done(w, r, err)
}

func (s *server) deleteTagHandler(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteTag(r.Context(), id)
	if err == nil {
		s.audit(r, "tag.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}

func (s *server) appTags(w http.ResponseWriter, r *http.Request) {
	appID := pathID(r)
	if _, err := s.store.App(r.Context(), appID); err != nil {
		s.done(w, r, err)
		return
	}
	tags, err := s.store.Tags(r.Context())
	if err != nil {
		s.done(w, r, err)
		return
	}
	selected := []int64{}
	for _, tag := range tags {
		for _, res := range tag.Resources {
			if res.ResourceType == "app" && res.ResourceID == appID {
				selected = append(selected, tag.ID)
				break
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"tags": tags, "selected": selected})
}
func (s *server) setAppTags(w http.ResponseWriter, r *http.Request) {
	var in struct {
		TagIDs []int64 `json:"tagIds"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	if len(in.TagIDs) > 100 {
		fieldError(w, "tagIds", problem.FormInvalid)
		return
	}
	seen := map[int64]bool{}
	ids := []int64{}
	for _, id := range in.TagIDs {
		if id <= 0 {
			fieldError(w, "tagIds", problem.FormInvalid)
			return
		}
		if !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	err := s.store.SetAppTags(r.Context(), pathID(r), ids)
	if err == nil {
		s.audit(r, "app.tags.update", strconv.FormatInt(pathID(r), 10), strconv.Itoa(len(ids)))
	}
	s.done(w, r, err)
}
