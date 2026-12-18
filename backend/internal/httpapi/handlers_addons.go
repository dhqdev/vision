package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
)

func (s *Server) handleListAddons(w http.ResponseWriter, r *http.Request) {
	list, err := s.Addons.List(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"addons": list})
}

type addonInput struct {
	TransportURL string `json:"transportUrl"`
	RegistryID   string `json:"registryId"`
}

func (s *Server) handleInstallAddon(w http.ResponseWriter, r *http.Request) {
	var in addonInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	uid := principal(r).UserID
	var (
		a   *addons.Installed
		err error
	)
	switch {
	case strings.TrimSpace(in.TransportURL) != "":
		a, err = s.Addons.Install(r.Context(), uid, in.TransportURL)
	case in.RegistryID != "":
		a, err = s.Addons.InstallFromRegistry(r.Context(), uid, in.RegistryID)
	default:
		badRequest(w, r, "transportUrl or registryId is required")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, a)
}

func (s *Server) handleInspectAddon(w http.ResponseWriter, r *http.Request) {
	var in addonInput
	if err := readJSON(r, &in); err != nil || strings.TrimSpace(in.TransportURL) == "" {
		badRequest(w, r, "transportUrl is required")
		return
	}
	res, err := s.Addons.Inspect(r.Context(), principal(r).UserID, in.TransportURL)
	if err != nil {
		if res == nil {
			s.fail(w, r, err)
			return
		}
		// Return the lint report together with the error so the UI can show it.
		writeJSON(w, http.StatusOK, struct {
			*addons.InspectResult
			Error string `json:"error"`
		}{res, err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleReorderAddons(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Keys []string `json:"keys"`
	}
	if err := readJSON(r, &in); err != nil || len(in.Keys) == 0 {
		badRequest(w, r, "keys (the add-on keys in the new order) is required")
		return
	}
	list, err := s.Addons.Reorder(r.Context(), principal(r).UserID, in.Keys)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"addons": list})
}

func (s *Server) handleRefreshAllAddons(w http.ResponseWriter, r *http.Request) {
	res, err := s.Addons.RefreshAll(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": res})
}

func (s *Server) handleResetAddons(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), s.Config.AddonTimeout+5*time.Second)
	defer cancel()
	res, err := s.Addons.Reset(ctx, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	list, err := s.Addons.List(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"result": res, "addons": list})
}

func (s *Server) handleGetAddon(w http.ResponseWriter, r *http.Request) {
	a, err := s.Addons.Get(r.Context(), principal(r).UserID, r.PathValue("key"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handlePatchAddon(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Enabled *bool `json:"enabled"`
	}
	if err := readJSON(r, &in); err != nil || in.Enabled == nil {
		badRequest(w, r, "enabled (boolean) is required")
		return
	}
	a, err := s.Addons.SetEnabled(r.Context(), principal(r).UserID, r.PathValue("key"), *in.Enabled)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handleDeleteAddon(w http.ResponseWriter, r *http.Request) {
	if err := s.Addons.Uninstall(r.Context(), principal(r).UserID, r.PathValue("key")); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleRefreshAddon(w http.ResponseWriter, r *http.Request) {
	a, err := s.Addons.Refresh(r.Context(), principal(r).UserID, r.PathValue("key"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

// Registry -------------------------------------------------------------------

func (s *Server) handleRegistry(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := addons.RegistryFilter{
		Query: q.Get("q"), Category: q.Get("category"), Type: q.Get("type"),
		Resource: q.Get("resource"), Source: q.Get("source"),
	}
	items, err := s.Addons.Registry(r.Context(), principal(r).UserID, f)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	total := len(items)
	limit := queryInt(r, "limit", 200, 1, 1000)
	offset := queryInt(r, "offset", 0, 0, 1<<30)
	if offset > len(items) {
		offset = len(items)
	}
	items = items[offset:]
	if len(items) > limit {
		items = items[:limit]
	}
	writeJSON(w, http.StatusOK, map[string]any{"total": total, "offset": offset, "limit": limit, "addons": items, "lastSync": s.Addons.LastSync()})
}

var categoryLabels = []struct{ ID, Label string }{
	{addons.CatOfficial, "Oficiais"},
	{addons.CatBrazil, "Brasil / PT-BR"},
	{addons.CatMovies, "Filmes"},
	{addons.CatSeries, "Séries"},
	{addons.CatAnime, "Anime"},
	{addons.CatAsianDrama, "Doramas (asiáticos)"},
	{addons.CatBollywood, "Bollywood"},
	{addons.CatTV, "TV ao vivo"},
	{addons.CatRadios, "Rádios"},
	{addons.CatMusic, "Música"},
	{addons.CatStreams, "Streams"},
	{addons.CatHTTP, "Streams HTTP"},
	{addons.CatTorrent, "Torrent (P2P)"},
	{addons.CatDebrid, "Debrid"},
	{addons.CatUsenet, "Usenet"},
	{addons.CatCatalogs, "Catálogos"},
	{addons.CatMetadata, "Metadados"},
	{addons.CatSubtitles, "Legendas"},
	{addons.CatTracking, "Rastreamento (Trakt, Simkl...)"},
	{addons.CatMisc, "Outros"},
}

func (s *Server) handleRegistryCategories(w http.ResponseWriter, r *http.Request) {
	counts := map[string]int{}
	for _, e := range addons.AllEntries() {
		for _, c := range e.Categories {
			counts[c]++
		}
	}
	out := make([]map[string]any, 0, len(categoryLabels))
	for _, c := range categoryLabels {
		out = append(out, map[string]any{"id": c.ID, "label": c.Label, "count": counts[c.ID]})
	}
	writeJSON(w, http.StatusOK, map[string]any{"categories": out})
}

func (s *Server) handleRegistrySyncStatus(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"sources": s.Config.RegistrySources, "interval": s.Config.RegistrySyncInterval.String(), "lastSync": s.Addons.LastSync(),
	})
}

func (s *Server) handleRegistrySync(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	writeJSON(w, http.StatusOK, map[string]any{"results": s.Addons.SyncCommunity(ctx)})
}
