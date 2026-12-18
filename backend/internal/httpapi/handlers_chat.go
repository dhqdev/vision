package httpapi

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

// Chat limits. The support team (administrators) has none.
const (
	chatMaxText          = 4000
	chatMaxAttachment    = 15 << 20
	chatMaxUploadsPerDay = 60
	chatMaxPerMinute     = 30
	chatDeleteWindow     = 24 * time.Hour
)

// Types shown inside the page (image, audio, video, PDF). Anything else is
// only downloaded: HTML or SVG sent by a user never opens on the app origin.
var chatInlineTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/gif": true, "image/webp": true, "application/pdf": true,
	"audio/mp4": true, "audio/mpeg": true, "audio/aac": true, "audio/webm": true, "audio/ogg": true, "audio/wav": true, "audio/x-m4a": true,
	"video/mp4": true, "video/webm": true, "video/quicktime": true,
}

var chatSignatures = map[string][]byte{
	"image/jpeg": {0xff, 0xd8, 0xff}, "image/png": []byte("\x89PNG"), "image/gif": []byte("GIF8"),
	"image/webp": []byte("RIFF"), "application/pdf": []byte("%PDF"),
}

var mimeRe = regexp.MustCompile(`^[a-z0-9.+-]+/[a-z0-9.+-]+$`)

// chatSafeMime is the type the server declares when serving the file back.
func chatSafeMime(declared string, data []byte) string {
	t := strings.ToLower(strings.TrimSpace(strings.SplitN(declared, ";", 2)[0]))
	if t == "image/jpg" {
		t = "image/jpeg"
	}
	if sig, ok := chatSignatures[t]; ok {
		if bytes.HasPrefix(data, sig) {
			return t
		}
		return "application/octet-stream"
	}
	if chatInlineTypes[t] || mimeRe.MatchString(t) {
		return t
	}
	return "application/octet-stream"
}

func chatSafeName(name string) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(name) {
		if r < 0x20 || r == 0x7f || r == '/' || r == '\\' || r == '"' {
			continue
		}
		b.WriteRune(r)
	}
	out := []rune(b.String())
	if len(out) > 160 {
		out = out[:160]
	}
	if len(out) == 0 {
		return "arquivo"
	}
	return string(out)
}

func clampInt(v, lo, hi int64) int64 {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func headerInt(r *http.Request, key string) int64 {
	n, _ := strconv.ParseInt(strings.TrimSpace(r.Header.Get(key)), 10, 64)
	return n
}

func queryInt64(r *http.Request, key string) int64 {
	n, _ := strconv.ParseInt(r.URL.Query().Get(key), 10, 64)
	if n < 0 {
		return 0
	}
	return n
}

// isChatUpload tells limitBody to accept a larger body.
func isChatUpload(r *http.Request) bool {
	if r.Method != http.MethodPost {
		return false
	}
	p := r.URL.Path
	return p == "/api/chat/attachments" || (strings.HasPrefix(p, "/api/admin/chat/") && strings.HasSuffix(p, "/attachments"))
}

// ───────────── shared ─────────────

func (s *Server) notifyChatMessage(m *store.ChatMessage) {
	s.chat.toUser(m.UserID, map[string]any{"type": "message", "message": m})
	s.chat.toAdmins(m.UserID, map[string]any{"type": "admin-message", "userId": m.UserID, "message": m})
}

func (s *Server) readChatUpload(w http.ResponseWriter, r *http.Request, userID, by string) {
	if r.ContentLength > chatMaxAttachment {
		writeError(w, r, http.StatusRequestEntityTooLarge, "too_large", "Arquivo grande demais (máximo 15 MB)")
		return
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, chatMaxAttachment+1))
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			writeError(w, r, http.StatusRequestEntityTooLarge, "too_large", "Arquivo grande demais (máximo 15 MB)")
			return
		}
		badRequest(w, r, "não foi possível ler o arquivo")
		return
	}
	if len(data) == 0 {
		badRequest(w, r, "Arquivo vazio")
		return
	}
	if len(data) > chatMaxAttachment {
		writeError(w, r, http.StatusRequestEntityTooLarge, "too_large", "Arquivo grande demais (máximo 15 MB)")
		return
	}
	name, _ := url.QueryUnescape(r.Header.Get("X-File-Name"))
	a := &store.ChatAttachment{
		UserID: userID, UploadedBy: by,
		Mime:       chatSafeMime(r.Header.Get("Content-Type"), data),
		Name:       chatSafeName(name),
		DurationMs: clampInt(headerInt(r, "X-Duration-Ms"), 0, 3_600_000),
		Width:      int(clampInt(headerInt(r, "X-Width"), 0, 20000)),
		Height:     int(clampInt(headerInt(r, "X-Height"), 0, 20000)),
	}
	if err := s.Store.AddChatAttachment(r.Context(), a, data); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"attachment": a})
}

type chatSendInput struct {
	Text         string `json:"text"`
	AttachmentID int64  `json:"attachmentId"`
	LocalID      string `json:"localId"`
}

func (in *chatSendInput) clean() {
	in.Text = strings.TrimSpace(strings.ReplaceAll(in.Text, "\r\n", "\n"))
	if r := []rune(in.Text); len(r) > chatMaxText {
		in.Text = string(r[:chatMaxText])
	}
	if len(in.LocalID) > 40 {
		in.LocalID = in.LocalID[:40]
	}
}

// sendChat validates and records a message from one side of a conversation.
func (s *Server) sendChat(w http.ResponseWriter, r *http.Request, userID, from, authorID string, in chatSendInput) {
	ctx := r.Context()
	if in.AttachmentID > 0 {
		a, _, err := s.Store.GetChatAttachment(ctx, in.AttachmentID, false)
		if err != nil || a.UserID != userID || a.Used || a.UploadedBy != from {
			badRequest(w, r, "Anexo não encontrado. Mande de novo.")
			return
		}
	}
	if in.Text == "" && in.AttachmentID <= 0 {
		badRequest(w, r, "Escreva uma mensagem")
		return
	}
	m := &store.ChatMessage{UserID: userID, From: from, Text: in.Text, AuthorID: authorID, LocalID: in.LocalID}
	err := s.Store.AddChatMessage(ctx, m, in.AttachmentID)
	if errors.Is(err, store.ErrConflict) {
		// Sent twice (the network dropped mid-request): answer with the first one.
		if prev, perr := s.Store.ChatMessageByLocalID(ctx, userID, in.LocalID); perr == nil {
			writeJSON(w, http.StatusOK, map[string]any{"message": prev})
			return
		}
	}
	if err != nil {
		if errors.Is(err, store.ErrNotFound) {
			badRequest(w, r, "Anexo não encontrado. Mande de novo.")
			return
		}
		s.fail(w, r, err)
		return
	}
	full, err := s.Store.GetChatMessage(ctx, m.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.notifyChatMessage(full)
	writeJSON(w, http.StatusCreated, map[string]any{"message": full})
}

func (s *Server) serveChatAttachment(w http.ResponseWriter, r *http.Request, a *store.ChatAttachment, data []byte) {
	inline := chatInlineTypes[a.Mime] && !queryBool(r, "download")
	ascii := strings.Map(func(r rune) rune {
		if r < 0x20 || r > 0x7e {
			return -1
		}
		return r
	}, a.Name)
	if ascii == "" {
		ascii = "arquivo"
	}
	disp := "attachment"
	ctype := "application/octet-stream"
	if inline {
		disp, ctype = "inline", a.Mime
	}
	h := w.Header()
	h.Set("Content-Type", ctype)
	h.Set("Content-Disposition", fmt.Sprintf(`%s; filename="%s"; filename*=UTF-8''%s`, disp, ascii, url.PathEscape(a.Name)))
	// The file never changes (a new id for each upload).
	h.Set("Cache-Control", "private, max-age=31536000, immutable")
	// Even opened directly, a user's file runs no script and reads no session.
	h.Set("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

func chatIDParam(r *http.Request, name string) int64 {
	n, _ := strconv.ParseInt(r.PathValue(name), 10, 64)
	return n
}

// ───────────── live events (Server-Sent Events) ─────────────

func (s *Server) handleChatEvents(w http.ResponseWriter, r *http.Request) {
	p := principal(r)
	rc := http.NewResponseController(w)
	h := w.Header()
	h.Set("Content-Type", "text/event-stream")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Accel-Buffering", "no") // nginx: deliver each event at once
	sub := s.chat.subscribe(p.UserID, p.IsAdmin())
	defer s.chat.unsubscribe(sub)
	w.WriteHeader(http.StatusOK)
	write := func(b []byte) bool {
		if _, err := w.Write(b); err != nil {
			return false
		}
		return rc.Flush() == nil
	}
	hello := encodeEvent(map[string]any{"type": "hello", "supportOnline": s.chat.supportOnline(), "support": p.IsAdmin()})
	if !write([]byte("retry: 3000\ndata: " + string(hello) + "\n\n")) {
		return
	}
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-ping.C:
			if !write([]byte(": ping\n\n")) {
				return
			}
		case msg, ok := <-sub.ch:
			if !ok {
				return // fell behind: the client reconnects and reloads
			}
			if !write([]byte("data: " + string(msg) + "\n\n")) {
				return
			}
		}
	}
}

// ───────────── user side ─────────────

func (s *Server) handleChatGet(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	uid := principal(r).UserID
	msgs, more, err := s.Store.ListChatMessages(ctx, uid, queryInt64(r, "before"), queryInt64(r, "after"), queryInt(r, "limit", 40, 1, 100))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	c, err := s.Store.GetChatConversation(ctx, uid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	unread, err := s.Store.ChatUnreadForUser(ctx, uid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"messages": msgs, "hasMore": more, "readByUserUntil": c.ReadUserUntil, "readBySupportUntil": c.ReadAdminUntil,
		"unread": unread, "supportOnline": s.chat.supportOnline(),
	})
}

func (s *Server) handleChatSummary(w http.ResponseWriter, r *http.Request) {
	p := principal(r)
	var (
		unread int
		err    error
	)
	if p.IsAdmin() {
		// The support team's balloon leads to the inbox.
		unread, err = s.Store.ChatUnreadForSupport(r.Context())
	} else {
		unread, err = s.Store.ChatUnreadForUser(r.Context(), p.UserID)
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unread": unread, "supportOnline": s.chat.supportOnline(), "support": p.IsAdmin()})
}

func (s *Server) handleChatUpload(w http.ResponseWriter, r *http.Request) {
	uid := principal(r).UserID
	n, err := s.Store.ChatUploadsSince(r.Context(), uid, time.Now().Add(-24*time.Hour).UnixMilli())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n >= chatMaxUploadsPerDay {
		writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Você chegou ao limite de anexos de hoje. Tente amanhã.")
		return
	}
	s.readChatUpload(w, r, uid, store.ChatFromUser)
}

func (s *Server) handleChatSend(w http.ResponseWriter, r *http.Request) {
	var in chatSendInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	in.clean()
	uid := principal(r).UserID
	if prev, err := s.Store.ChatMessageByLocalID(r.Context(), uid, in.LocalID); err == nil {
		writeJSON(w, http.StatusOK, map[string]any{"message": prev})
		return
	}
	n, err := s.Store.ChatSentRecently(r.Context(), uid, time.Now().Add(-time.Minute).UnixMilli())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if n >= chatMaxPerMinute {
		w.Header().Set("Retry-After", "60")
		writeError(w, r, http.StatusTooManyRequests, "rate_limited", "Muitas mensagens seguidas. Espere um minuto.")
		return
	}
	s.sendChat(w, r, uid, store.ChatFromUser, uid, in)
}

type chatReadInput struct {
	Until int64 `json:"until"`
}

func (s *Server) handleChatRead(w http.ResponseWriter, r *http.Request) {
	var in chatReadInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	uid := principal(r).UserID
	until, moved, err := s.Store.MarkChatRead(r.Context(), uid, store.ChatFromUser, in.Until)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if moved {
		s.chat.toAdmins(uid, map[string]any{"type": "admin-read", "userId": uid, "who": store.ChatFromUser, "until": until})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "until": until})
}

func (s *Server) handleChatTyping(w http.ResponseWriter, r *http.Request) {
	uid := principal(r).UserID
	s.chat.toAdmins(uid, map[string]any{"type": "admin-typing", "userId": uid})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleChatAttachment(w http.ResponseWriter, r *http.Request) {
	a, data, err := s.Store.GetChatAttachment(r.Context(), chatIDParam(r, "id"), true)
	if err != nil || a.UserID != principal(r).UserID {
		writeError(w, r, http.StatusNotFound, "not_found", "Arquivo não encontrado")
		return
	}
	s.serveChatAttachment(w, r, a, data)
}

func (s *Server) handleChatDelete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	m, err := s.Store.GetChatMessage(ctx, chatIDParam(r, "id"))
	if err != nil || m.UserID != principal(r).UserID || m.From != store.ChatFromUser {
		writeError(w, r, http.StatusNotFound, "not_found", "Mensagem não encontrada")
		return
	}
	if time.Since(time.UnixMilli(m.CreatedAt)) > chatDeleteWindow {
		writeError(w, r, http.StatusConflict, "too_old", "Só dá para apagar mensagens de até 24 horas")
		return
	}
	s.deleteChat(w, r, m.ID)
}

func (s *Server) deleteChat(w http.ResponseWriter, r *http.Request, id int64) {
	if err := s.Store.DeleteChatMessage(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	m, err := s.Store.GetChatMessage(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.notifyChatMessage(m)
	writeJSON(w, http.StatusOK, map[string]any{"message": m})
}

// ───────────── support side (administrators) ─────────────

func (s *Server) handleAdminChatInbox(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ChatInbox(r.Context(), r.URL.Query().Get("q"), 300)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for i := range items {
		items[i].Online = s.chat.online(items[i].UserID)
	}
	unread, err := s.Store.ChatUnreadForSupport(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"conversations": items, "unread": unread})
}

func (s *Server) handleAdminChatSummary(w http.ResponseWriter, r *http.Request) {
	unread, err := s.Store.ChatUnreadForSupport(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"unread": unread})
}

// chatPeer loads the user of the conversation the support opened.
func (s *Server) chatPeer(w http.ResponseWriter, r *http.Request) (*store.User, bool) {
	u, err := s.Store.GetUserByID(r.Context(), r.PathValue("userId"))
	if err != nil {
		writeError(w, r, http.StatusNotFound, "not_found", "Usuário não encontrado")
		return nil, false
	}
	if u.ID == principal(r).UserID {
		badRequest(w, r, "Esta é a sua própria conta")
		return nil, false
	}
	return u, true
}

func (s *Server) handleAdminChatGet(w http.ResponseWriter, r *http.Request) {
	u, ok := s.chatPeer(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	msgs, more, err := s.Store.ListChatMessages(ctx, u.ID, queryInt64(r, "before"), queryInt64(r, "after"), queryInt(r, "limit", 40, 1, 100))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	c, err := s.Store.GetChatConversation(ctx, u.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user": map[string]any{
			"id": u.ID, "name": u.Name, "email": u.Email, "role": u.Role, "disabled": u.Disabled,
			"createdAt": u.CreatedAt, "lastLoginAt": u.LastLoginAt, "online": s.chat.online(u.ID),
		},
		"messages": msgs, "hasMore": more, "readByUserUntil": c.ReadUserUntil, "readBySupportUntil": c.ReadAdminUntil,
	})
}

func (s *Server) handleAdminChatUpload(w http.ResponseWriter, r *http.Request) {
	u, ok := s.chatPeer(w, r)
	if !ok {
		return
	}
	s.readChatUpload(w, r, u.ID, store.ChatFromSupport)
}

func (s *Server) handleAdminChatSend(w http.ResponseWriter, r *http.Request) {
	u, ok := s.chatPeer(w, r)
	if !ok {
		return
	}
	var in chatSendInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	in.clean()
	if prev, err := s.Store.ChatMessageByLocalID(r.Context(), u.ID, in.LocalID); err == nil {
		writeJSON(w, http.StatusOK, map[string]any{"message": prev})
		return
	}
	s.sendChat(w, r, u.ID, store.ChatFromSupport, principal(r).UserID, in)
}

func (s *Server) handleAdminChatRead(w http.ResponseWriter, r *http.Request) {
	u, ok := s.chatPeer(w, r)
	if !ok {
		return
	}
	var in chatReadInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	until, moved, err := s.Store.MarkChatRead(r.Context(), u.ID, store.ChatFromSupport, in.Until)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if moved {
		s.chat.toUser(u.ID, map[string]any{"type": "read", "until": until})
		s.chat.toAdmins(u.ID, map[string]any{"type": "admin-read", "userId": u.ID, "who": store.ChatFromSupport, "until": until})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "until": until})
}

func (s *Server) handleAdminChatTyping(w http.ResponseWriter, r *http.Request) {
	u, ok := s.chatPeer(w, r)
	if !ok {
		return
	}
	s.chat.toUser(u.ID, map[string]any{"type": "typing"})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleAdminChatAttachment(w http.ResponseWriter, r *http.Request) {
	a, data, err := s.Store.GetChatAttachment(r.Context(), chatIDParam(r, "id"), true)
	if err != nil {
		writeError(w, r, http.StatusNotFound, "not_found", "Arquivo não encontrado")
		return
	}
	s.serveChatAttachment(w, r, a, data)
}

func (s *Server) handleAdminChatDelete(w http.ResponseWriter, r *http.Request) {
	m, err := s.Store.GetChatMessage(r.Context(), chatIDParam(r, "id"))
	if err != nil || m.From != store.ChatFromSupport {
		writeError(w, r, http.StatusNotFound, "not_found", "Mensagem não encontrada")
		return
	}
	s.deleteChat(w, r, m.ID)
}
