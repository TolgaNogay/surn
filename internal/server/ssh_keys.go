package server

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"surn/internal/problem"
	"surn/internal/project"
	"surn/internal/store"
)

func (s *server) sshKeys(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.SSHKeys(r.Context())
	s.reply(w, r, http.StatusOK, list, err)
}

func (s *server) createSSHKey(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name       string `json:"name"`
		PrivateKey string `json:"privateKey"`
	}
	if !s.readJSON(w, r, &in) {
		return
	}
	name, wrong := project.CleanName(in.Name)
	if wrong != "" {
		fieldError(w, "name", wrong)
		return
	}
	var k store.SSHKey
	var err error
	if strings.TrimSpace(in.PrivateKey) == "" {
		k, err = s.deploys.CreateGeneratedSSHKey(r.Context(), name)
	} else {
		k, err = s.deploys.ImportSSHKey(r.Context(), name, in.PrivateKey)
		if err != nil && !errors.Is(err, store.ErrNameTaken) {
			fieldError(w, "privateKey", problem.SSHKeyInvalid)
			return
		}
	}
	if err == nil {
		s.audit(r, "ssh_key.create", strconv.FormatInt(k.ID, 10), name)
	}
	s.reply(w, r, http.StatusCreated, k, err)
}

func (s *server) deleteSSHKey(w http.ResponseWriter, r *http.Request) {
	id := pathID(r)
	err := s.store.DeleteSSHKey(r.Context(), id)
	if err == nil {
		s.audit(r, "ssh_key.delete", strconv.FormatInt(id, 10), "")
	}
	s.done(w, r, err)
}
