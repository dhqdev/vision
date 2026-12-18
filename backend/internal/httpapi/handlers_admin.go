package httpapi

import (
	"net/http"
	"runtime"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/version"
)

func (s *Server) handleAdminStats(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	users, err := s.Store.CountUsers(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	installs, err := s.Store.CountAddonInstalls(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	community, _ := s.Store.ListCommunityAddons(ctx)
	schema, _ := s.Store.SchemaVersion(ctx)
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	torrents := map[string]any{"enabled": s.Torrents != nil}
	if s.Torrents != nil {
		list := s.Torrents.List()
		var speed float64
		for _, t := range list {
			speed += t.DownloadSpeed
		}
		torrents["active"] = len(list)
		torrents["downloadSpeed"] = speed
		torrents["listenPort"] = s.Torrents.ListenPort()
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"version":         version.Get(),
		"schemaVersion":   schema,
		"uptimeSeconds":   int(time.Since(s.StartedAt).Seconds()),
		"users":           users,
		"addonInstalls":   installs,
		"communityAddons": len(community),
		"addonCache":      s.Client.CacheStats(),
		"torrents":        torrents,
		"transcode":       s.Transcoder != nil,
		"runtime": map[string]any{
			"go": runtime.Version(), "os": runtime.GOOS, "arch": runtime.GOARCH, "cpus": runtime.NumCPU(),
			"goroutines": runtime.NumGoroutine(), "heapAllocBytes": mem.HeapAlloc, "sysBytes": mem.Sys,
		},
	})
}

func (s *Server) handleAdminUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.Store.ListUsers(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"users": users})
}

func (s *Server) handleAdminPatchUser(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Role     *string `json:"role"`
		Disabled *bool   `json:"disabled"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	id := r.PathValue("id")
	u, err := s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "o super admin é definido na stack e não pode ser alterado aqui")
		return
	}
	losesAdmin := u.Role == store.RoleAdmin && !u.Disabled &&
		((in.Role != nil && *in.Role != store.RoleAdmin) || (in.Disabled != nil && *in.Disabled))
	if losesAdmin {
		if n, err := s.Store.CountAdmins(ctx); err == nil && n <= 1 {
			writeError(w, r, http.StatusConflict, "last_admin", "the server needs at least one active administrator")
			return
		}
	}
	if in.Role != nil {
		if *in.Role != store.RoleAdmin && *in.Role != store.RoleUser {
			badRequest(w, r, "role must be admin or user")
			return
		}
		if err := s.Store.SetUserRole(ctx, id, *in.Role); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	if in.Disabled != nil {
		if err := s.Store.SetUserDisabled(ctx, id, *in.Disabled); err != nil {
			s.fail(w, r, err)
			return
		}
		if *in.Disabled {
			_ = s.Store.RevokeUserTokens(ctx, id)
		}
	}
	u, err = s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	if id == principal(r).UserID {
		writeError(w, r, http.StatusConflict, "self_delete", "use DELETE /api/me to delete your own account")
		return
	}
	u, err := s.Store.GetUserByID(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "o super admin é definido na stack e não pode ser apagado")
		return
	}
	if u.Role == store.RoleAdmin && !u.Disabled {
		if n, err := s.Store.CountAdmins(ctx); err == nil && n <= 1 {
			writeError(w, r, http.StatusConflict, "last_admin", "the server needs at least one administrator")
			return
		}
	}
	if err := s.Store.DeleteUser(ctx, id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleAdminPurgeCache(w http.ResponseWriter, r *http.Request) {
	before := s.Client.CacheStats()
	s.Client.PurgeCache()
	writeJSON(w, http.StatusOK, map[string]any{"purged": before.Entries})
}
