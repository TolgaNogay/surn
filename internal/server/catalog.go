package server

import (
	"net/http"

	"surn/internal/catalog"
)

func (s *server) resourceCatalog(w http.ResponseWriter, r *http.Request) {
	items := catalog.List()
	general, _ := s.store.GeneralSettings(r.Context())
	s.reply(w, r, http.StatusOK, map[string]any{
		"items":      items,
		"publicIpv4": general.PublicIPv4,
	}, nil)
}
