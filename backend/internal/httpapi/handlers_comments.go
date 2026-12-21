package httpapi

import (
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dhqdev/vision/backend/internal/store"
)

const (
	commentMaxRunes = 1000
	// A profile comments at most once in this interval (against flooding).
	commentInterval = 15 * time.Second
)

// commentView is a comment as the app shows it.
type commentView struct {
	store.Comment
	Mine      bool `json:"mine"`
	CanDelete bool `json:"canDelete"`
}

func (s *Server) viewComment(r *http.Request, c store.Comment) commentView {
	p := principal(r)
	mine := c.ProfileID == p.Owner()
	return commentView{Comment: c, Mine: mine, CanDelete: mine || p.IsAdmin() || p.IsSuperAdmin()}
}

func validCommentItem(typ, id string) bool {
	return typ != "" && id != "" && len(typ) <= 32 && len(id) <= 200
}

func (s *Server) handleComments(w http.ResponseWriter, r *http.Request) {
	typ, id := r.PathValue("type"), r.PathValue("id")
	if !validCommentItem(typ, id) {
		writeError(w, r, http.StatusBadRequest, "invalid_request", "título inválido")
		return
	}
	// Perfis infantis não veem nem escrevem comentários.
	if principal(r).Kids {
		writeJSON(w, http.StatusOK, map[string]any{"comments": []commentView{}, "hasMore": false, "total": 0, "disabled": true})
		return
	}
	before, _ := strconv.ParseInt(r.URL.Query().Get("before"), 10, 64)
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	list, more, total, err := s.Store.ListComments(r.Context(), id, before, limit)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]commentView, 0, len(list))
	for _, c := range list {
		out = append(out, s.viewComment(r, c))
	}
	writeJSON(w, http.StatusOK, map[string]any{"comments": out, "hasMore": more, "total": total})
}

func (s *Server) handleAddComment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p := principal(r)
	typ, id := r.PathValue("type"), r.PathValue("id")
	if !validCommentItem(typ, id) {
		writeError(w, r, http.StatusBadRequest, "invalid_request", "título inválido")
		return
	}
	if p.Kids {
		writeError(w, r, http.StatusForbidden, "forbidden", "Perfis infantis não podem comentar")
		return
	}
	var in struct {
		Text    string `json:"text"`
		Spoiler bool   `json:"spoiler"`
	}
	if err := readJSON(r, &in); err != nil {
		writeError(w, r, http.StatusBadRequest, "invalid_request", err.Error())
		return
	}
	text := strings.TrimSpace(strings.ReplaceAll(in.Text, "\r\n", "\n"))
	if text == "" {
		writeError(w, r, http.StatusBadRequest, "invalid_request", "Escreva alguma coisa")
		return
	}
	if utf8.RuneCountInString(text) > commentMaxRunes {
		writeError(w, r, http.StatusBadRequest, "invalid_request", "O comentário passou de 1000 caracteres")
		return
	}
	if last, err := s.Store.LastCommentAt(ctx, p.Owner()); err == nil && time.Since(last) < commentInterval {
		w.Header().Set("Retry-After", strconv.Itoa(int((commentInterval-time.Since(last)).Seconds())+1))
		writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Espere alguns segundos para comentar de novo")
		return
	}
	c := &store.Comment{ItemType: typ, ItemID: id, UserID: p.UserID, ProfileID: p.Owner(), Text: text, Spoiler: in.Spoiler}
	if prof, err := s.Store.GetProfile(ctx, p.UserID, p.Owner()); err == nil {
		c.Author, c.Avatar = prof.Name, prof.Avatar
	}
	if c.Author == "" {
		if u, err := s.Store.GetUserByID(ctx, p.UserID); err == nil {
			c.Author = u.Name
		}
	}
	if c.Author == "" {
		c.Author = "Alguém"
	}
	if err := s.Store.AddComment(ctx, c); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"comment": s.viewComment(r, *c)})
}

func (s *Server) handleDeleteComment(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	n, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	c, err := s.Store.GetComment(ctx, n)
	if err != nil || !s.viewComment(r, *c).CanDelete {
		writeError(w, r, http.StatusNotFound, "not_found", "Comentário não encontrado")
		return
	}
	if err := s.Store.DeleteComment(ctx, c.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
