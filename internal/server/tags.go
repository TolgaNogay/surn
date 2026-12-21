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
