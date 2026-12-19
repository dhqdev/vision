package httpapi

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/routing"
)

// Super admin panel: the system add-ons (active for every user), their health
// (manifest HTTP status, latency, sample stream request, uptime) and a check
// of the whole catalog ("who is up").

type systemSummary struct {
	Total       int        `json:"total"`
	Enabled     int        `json:"enabled"`
	Online      int        `json:"online"`
	Degraded    int        `json:"degraded"`
	Offline     int        `json:"offline"`
	Unknown     int        `json:"unknown"`
	LastCheckAt *time.Time `json:"lastCheckAt,omitempty"`
	IntervalSec int64      `json:"checkIntervalSecs"`
}

func (s *Server) summarize(list []addons.SystemAddon) systemSummary {
	sum := systemSummary{Total: len(list), IntervalSec: int64(s.Config.AddonCheckInterval / time.Second)}
	for _, a := range list {
		if a.Enabled {
			sum.Enabled++
		}
		switch a.Health.State {
		case addons.HealthOnline:
			sum.Online++
		case addons.HealthDegraded:
			sum.Degraded++
		case addons.HealthOffline:
			sum.Offline++
		default:
			sum.Unknown++
		}
		if c := a.Health.CheckedAt; c != nil && (sum.LastCheckAt == nil || c.After(*sum.LastCheckAt)) {
			sum.LastCheckAt = c
		}
	}
	return sum
}

func (s *Server) writeSystemList(w http.ResponseWriter, r *http.Request, list []addons.SystemAddon) {
	writeJSON(w, http.StatusOK, map[string]any{"summary": s.summarize(list), "addons": list})
}

func (s *Server) handleSystemAddons(w http.ResponseWriter, r *http.Request) {
	list, err := s.Addons.ListSystem(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeSystemList(w, r, list)
}

func (s *Server) handleAddSystemAddon(w http.ResponseWriter, r *http.Request) {
	var in struct {
		TransportURL string `json:"transportUrl"`
		RegistryID   string `json:"registryId"`
		Note         string `json:"note"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if strings.TrimSpace(in.TransportURL) == "" && strings.TrimSpace(in.RegistryID) == "" {
		badRequest(w, r, "transportUrl or registryId is required")
		return
	}
	a, err := s.Addons.AddSystem(r.Context(), in.TransportURL, strings.TrimSpace(in.RegistryID), strings.TrimSpace(in.Note), true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, a)
}

func (s *Server) handleGetSystemAddon(w http.ResponseWriter, r *http.Request) {
	a, err := s.Addons.GetSystem(r.Context(), r.PathValue("key"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handlePatchSystemAddon(w http.ResponseWriter, r *http.Request) {
	var in addons.SystemPatch
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if in.Section != nil {
		sec := strings.TrimSpace(strings.ToLower(*in.Section))
		if sec != "" && !aggregator.ValidSection(sec) {
			badRequest(w, r, "section must be one of movie, series, anime, tv, radio, other (or empty for automatic)")
			return
		}
		in.Section = &sec
	}
	a, err := s.Addons.UpdateSystem(r.Context(), r.PathValue("key"), in)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handleDeleteSystemAddon(w http.ResponseWriter, r *http.Request) {
	if err := s.Addons.RemoveSystem(r.Context(), r.PathValue("key")); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleReorderSystemAddons(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Keys []string `json:"keys"`
	}
	if err := readJSON(r, &in); err != nil || len(in.Keys) == 0 {
		badRequest(w, r, "keys is required")
		return
	}
	list, err := s.Addons.ReorderSystem(r.Context(), in.Keys)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeSystemList(w, r, list)
}

func (s *Server) handleCheckSystemAddon(w http.ResponseWriter, r *http.Request) {
	a, err := s.Addons.CheckSystem(r.Context(), r.PathValue("key"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handleCheckAllSystemAddons(w http.ResponseWriter, r *http.Request) {
	list, err := s.Addons.CheckAllSystem(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeSystemList(w, r, list)
}

func (s *Server) handleCatalogStatus(w http.ResponseWriter, r *http.Request) {
	st := s.Addons.RegistryStatus()
	if st == nil {
		writeJSON(w, http.StatusOK, map[string]any{"running": false, "total": len(addons.AllEntries()), "items": []any{}})
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleCatalogCheck(w http.ResponseWriter, r *http.Request) {
	started := s.Addons.StartRegistryCheck()
	w.Header().Set("Location", "/api/superadmin/catalog/check")
	writeJSON(w, http.StatusAccepted, map[string]any{"started": started, "status": s.Addons.RegistryStatus()})
}

// handlePublicSystemAddons lists, for any user, the add-ons active for
// everyone (no transport URLs: they may contain keys).
func (s *Server) handlePublicSystemAddons(w http.ResponseWriter, r *http.Request) {
	list, err := s.Addons.PublicSystem(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"addons": list})
}

// Automatic routing ------------------------------------------------------------

var kindLabels = map[string]string{
	"movie": "Filmes", "series": "Séries", "anime": "Anime", "tv": "TV ao vivo", "channel": "Canais",
	"radio": "Rádio", "music": "Música", "podcast": "Podcasts", "events": "Eventos", "other": "Outros",
}

func kindLabel(k string) string {
	if l, ok := kindLabels[k]; ok {
		return l
	}
	return k
}

type routingKind struct {
	Kind    string          `json:"kind"`
	Label   string          `json:"label"`
	Best    *routing.Entry  `json:"best"`
	Ranking []routing.Entry `json:"ranking"`
}

// handleRouting shows, per kind of content, which system add-on is the best
// right now, the full ranking with its measurements and the latest switches.
func (s *Server) handleRouting(w http.ResponseWriter, r *http.Request) {
	list, err := s.Addons.ListSystem(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	system := map[string]addons.SystemAddon{}
	offers := map[string][]addons.SystemAddon{} // kind → enabled system add-ons with streams for it
	for _, a := range list {
		system[a.Key] = a
		if !a.Enabled || a.Manifest == nil || !slices.Contains(a.Resources, "stream") {
			continue
		}
		for _, t := range a.Types {
			k := routing.Kind(t)
			offers[k] = append(offers[k], a)
		}
	}
	keep := func(key string) bool { _, ok := system[key]; return ok }
	kinds := []string{}
	seen := map[string]bool{}
	for _, k := range append(s.Router.Kinds(), sortedKeys(offers)...) {
		if !seen[k] {
			seen[k] = true
			kinds = append(kinds, k)
		}
	}
	out := []routingKind{}
	for _, k := range kinds {
		rk := routingKind{Kind: k, Label: kindLabel(k), Ranking: s.Router.Ranking(k, keep)}
		measured := map[string]bool{}
		for _, e := range rk.Ranking {
			measured[e.Addon.Key] = true
		}
		for _, a := range offers[k] { // offered but not measured yet
			if !measured[a.Key] {
				rk.Ranking = append(rk.Ranking, routing.Entry{Stat: routing.Stat{Addon: routing.Ref{Key: a.Key, Name: a.Name, Logo: a.Logo}, Kind: k, Playback: -1}, Score: -1})
			}
		}
		if len(rk.Ranking) == 0 {
			continue
		}
		for i := range rk.Ranking {
			if rk.Ranking[i].Leader {
				e := rk.Ranking[i]
				rk.Best = &e
			}
		}
		out = append(out, rk)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"kinds":   out,
		"changes": s.Router.Changes(keep),
		"settings": map[string]any{
			"softTimeoutMs": s.Config.StreamSoftTimeout.Milliseconds(), "hysteresis": routing.Hysteresis,
			"failThreshold": routing.FailThreshold, "checkIntervalSecs": int64(s.Config.AddonCheckInterval / time.Second),
		},
	})
}

func sortedKeys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}

// handleRoutingReset forgets every measurement (the ranking starts over).
func (s *Server) handleRoutingReset(w http.ResponseWriter, r *http.Request) {
	s.Router.Reset()
	w.WriteHeader(http.StatusNoContent)
}
