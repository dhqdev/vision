package httpapi

import (
	"net/http"
	"strconv"
)

// handleProviders lists the streaming services to browse on Home (Netflix,
// Prime Video, Disney+…), with their logos. Kids profiles get none: the
// services' catalogs are not filtered by age.
func (s *Server) handleProviders(w http.ResponseWriter, r *http.Request) {
	if !s.TMDB.Enabled() || principal(r).Kids {
		writeJSON(w, http.StatusOK, map[string]any{"providers": []any{}})
		return
	}
	list, err := s.TMDB.StreamingServices(r.Context())
	if err != nil {
		s.tmdbFail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"providers": list})
}

// handleProviderTitles lists the most popular movies or series of a service.
func (s *Server) handleProviderTitles(w http.ResponseWriter, r *http.Request) {
	if !s.TMDB.Enabled() {
		writeError(w, r, http.StatusServiceUnavailable, "tmdb_disabled", "TMDB is not configured (VISION_TMDB_KEY)")
		return
	}
	if principal(r).Kids {
		writeError(w, r, http.StatusForbidden, "forbidden", "not available on kids profiles")
		return
	}
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		badRequest(w, r, "invalid provider id")
		return
	}
	typ := r.URL.Query().Get("type")
	if typ != "series" {
		typ = "movie"
	}
	page, _ := strconv.Atoi(r.URL.Query().Get("page"))
	if page > 50 {
		badRequest(w, r, "page must be at most 50")
		return
	}
	out, err := s.TMDB.ProviderTitles(r.Context(), id, typ, page)
	if err != nil {
		s.tmdbFail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
