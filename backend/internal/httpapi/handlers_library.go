package httpapi

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/store"
)

func (s *Server) handleLibrary(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	f := store.LibraryFilter{
		Type: q.Get("type"), Sort: q.Get("sort"),
		IncludeRemoved: queryBool(r, "includeRemoved"), IncludeTemp: queryBool(r, "includeTemp"),
		Limit: queryInt(r, "limit", 100, 1, 500), Offset: queryInt(r, "offset", 0, 0, 1<<30),
	}
	switch f.Sort {
	case "", "lastwatched", "name", "added", "timeswatched":
	default:
		badRequest(w, r, "sort must be lastwatched, name, added or timeswatched")
		return
	}
	items, err := s.Library.List(r.Context(), owner(r), f)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": s.names.library(items)})
}

func (s *Server) handleContinueWatching(w http.ResponseWriter, r *http.Request) {
	items, err := s.Library.ContinueWatching(r.Context(), owner(r), queryInt(r, "limit", 30, 1, 200))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": s.names.library(items)})
}

func (s *Server) handleGetLibraryItem(w http.ResponseWriter, r *http.Request) {
	it, err := s.Library.Get(r.Context(), owner(r), r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	it.Name = s.names.of(it.Type, it.ID, it.Name)
	writeJSON(w, http.StatusOK, it)
}

// readOptionalJSON decodes the body when there is one.
func readOptionalJSON(r *http.Request, v any) error {
	if r.Body == nil || r.ContentLength == 0 {
		return nil
	}
	err := json.NewDecoder(r.Body).Decode(v)
	if errors.Is(err, io.EOF) {
		return nil
	}
	if err != nil {
		return errors.New("invalid JSON: " + err.Error())
	}
	return nil
}

func (s *Server) handleAddLibraryItem(w http.ResponseWriter, r *http.Request) {
	var m library.MetaInput
	if err := readOptionalJSON(r, &m); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	metaInputFromPath(r, &m)
	it, err := s.Library.Add(r.Context(), owner(r), m)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, it)
}

func (s *Server) handleRemoveLibraryItem(w http.ResponseWriter, r *http.Request) {
	uid, id := owner(r), r.PathValue("id")
	if queryBool(r, "purge") {
		if err := s.Library.Purge(r.Context(), uid, id); err != nil {
			s.fail(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	it, err := s.Library.Remove(r.Context(), uid, id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, it)
}

func (s *Server) handleProgress(w http.ResponseWriter, r *http.Request) {
	var in library.ProgressInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	metaInputFromPath(r, &in.MetaInput)
	res, err := s.Library.UpdateProgress(r.Context(), owner(r), in)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (s *Server) handleWatched(w http.ResponseWriter, r *http.Request) {
	var in struct {
		library.MetaInput
		VideoIDs []string `json:"videoIds"`
		Watched  *bool    `json:"watched"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	watched := true
	if in.Watched != nil {
		watched = *in.Watched
	}
	metaInputFromPath(r, &in.MetaInput)
	it, err := s.Library.MarkWatched(r.Context(), owner(r), in.MetaInput, in.VideoIDs, watched)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, it)
}

func (s *Server) handleDismiss(w http.ResponseWriter, r *http.Request) {
	it, err := s.Library.Dismiss(r.Context(), owner(r), r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, it)
}

// Settings -------------------------------------------------------------------

func (s *Server) handleGetSettings(w http.ResponseWriter, r *http.Request) {
	st, err := s.Library.GetSettings(r.Context(), owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handlePatchSettings(w http.ResponseWriter, r *http.Request) {
	var patch json.RawMessage
	if err := readJSON(r, &patch); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	st, err := s.Library.PatchSettings(r.Context(), owner(r), patch)
	if err != nil {
		badRequest(w, r, err.Error())
		return
	}
	// The games already picked follow the new "how long before".
	if strings.Contains(string(patch), `"tvReminderMinutes"`) {
		if err := s.Store.SetReminderMinutes(r.Context(), owner(r), st.TVReminderMinutes); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handleResetSettings(w http.ResponseWriter, r *http.Request) {
	st, err := s.Library.ResetSettings(r.Context(), owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}
