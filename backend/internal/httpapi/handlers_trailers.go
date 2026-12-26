package httpapi

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/tmdb"
	"github.com/dhqdev/vision/backend/internal/trailers"
)

// handleTrailers returns the trailers of a movie or series, in the order worth
// trying. ?youtube= brings the videos the page already knows (the add-on's),
// tried after the ones of TMDB.
func (s *Server) handleTrailers(w http.ResponseWriter, r *http.Request) {
	typ, id := r.PathValue("type"), r.PathValue("id")
	list := []trailers.Trailer{}
	if s.Trailers != nil && (typ == "movie" || typ == "series") {
		var known []trailers.Trailer
		if d := s.tmdbDetails(r.Context(), typ, id, 2500*time.Millisecond); d != nil {
			dubbed := true
			if set, err := s.Library.GetSettings(r.Context(), owner(r)); err == nil {
				dubbed = preferredAudio(r, set.AudioLanguage) != audioSubbed
			}
			for _, v := range byVoice(d.Trailers, dubbed) {
				known = append(known, trailers.Trailer{ID: v.ID, Language: v.Language})
			}
		}
		for _, v := range strings.Split(r.URL.Query().Get("youtube"), ",") {
			known = append(known, trailers.Trailer{ID: strings.TrimSpace(v)})
		}
		list = s.Trailers.Find(r.Context(), known)
	}
	w.Header().Set("Cache-Control", "private, max-age=600")
	writeJSON(w, http.StatusOK, map[string]any{"trailers": list})
}

// byVoice puts first, among the Portuguese trailers, the ones dubbed or with
// subtitles, as the profile watches: "Trailer Oficial Dublado".
func byVoice(list []tmdb.Video, dubbed bool) []tmdb.Video {
	want, other := "dublado", "legendado"
	if !dubbed {
		want, other = other, want
	}
	rank := func(v tmdb.Video) int {
		name := strings.ToLower(v.Name)
		switch {
		case v.Language != "pt":
			return 3
		case strings.Contains(name, want):
			return 0
		case strings.Contains(name, other):
			return 2
		}
		return 1
	}
	out := slices.Clone(list)
	slices.SortStableFunc(out, func(a, b tmdb.Video) int { return rank(a) - rank(b) })
	return out
}
