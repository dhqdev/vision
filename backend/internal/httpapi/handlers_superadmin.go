package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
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
