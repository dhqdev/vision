package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dhqdev/vision/backend/internal/push"
	"github.com/dhqdev/vision/backend/internal/store"
)

const maxReminders = 100 // per profile

func (s *Server) pushOn(w http.ResponseWriter, r *http.Request) bool {
	if s.Push == nil {
		writeError(w, r, http.StatusServiceUnavailable, "push_off", "As notificações estão desligadas neste servidor")
		return false
	}
	return true
}

// handlePushInfo: the key the browser needs, and how many devices this
// profile has.
func (s *Server) handlePushInfo(w http.ResponseWriter, r *http.Request) {
	if s.Push == nil {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false})
		return
	}
	subs, err := s.Store.PushSubscriptions(r.Context(), owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "publicKey": s.Push.PublicKey(), "devices": len(subs)})
}

// handlePushSubscribe registers this device: the body is the browser's
// PushSubscription.
func (s *Server) handlePushSubscribe(w http.ResponseWriter, r *http.Request) {
	if !s.pushOn(w, r) {
		return
	}
	var in struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	err := s.Push.Subscribe(r.Context(), &store.PushSubscription{
		Endpoint: in.Endpoint, UserID: principal(r).UserID, ProfileID: owner(r), P256dh: in.Keys.P256dh, Auth: in.Keys.Auth,
	})
	if errors.Is(err, push.ErrBadSubscription) {
		badRequest(w, r, "Este navegador usa um serviço de notificações que o Vision não conhece")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handlePushUnsubscribe(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Endpoint string `json:"endpoint"`
	}
	if err := readJSON(r, &in); err != nil || in.Endpoint == "" {
		badRequest(w, r, "endpoint is required")
		return
	}
	if err := s.Store.DeletePushSubscription(r.Context(), principal(r).UserID, in.Endpoint); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handlePushTest sends a notification now, to see that it arrives.
func (s *Server) handlePushTest(w http.ResponseWriter, r *http.Request) {
	if !s.pushOn(w, r) {
		return
	}
	n, err := s.Push.Notify(r.Context(), owner(r), push.Message{
		Title: "Avisos ligados", Body: "É assim que o Vision avisa quando o seu jogo for começar.", URL: "/#/tv?jogos=1", Tag: "teste",
	}, 5*time.Minute)
	if err != nil {
		writeError(w, r, http.StatusBadGateway, "push_failed", "O serviço de notificações do seu aparelho não respondeu. Tente de novo daqui a pouco.")
		return
	}
	if n == 0 {
		writeError(w, r, http.StatusConflict, "no_device", "Nenhum aparelho deste perfil aceitou notificações ainda")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"sent": n})
}

// handleReminders lists the games and shows the profile asked to be told about.
func (s *Server) handleReminders(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.Reminders(r.Context(), owner(r), time.Now())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"reminders": list})
}

func (s *Server) handleAddReminder(w http.ResponseWriter, r *http.Request) {
	if !s.pushOn(w, r) {
		return
	}
	if principal(r).Kids {
		writeError(w, r, http.StatusForbidden, "forbidden", "Perfis infantis não têm TV ao vivo")
		return
	}
	var in store.Reminder
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	in.Title, in.ChannelName = strings.TrimSpace(in.Title), strings.TrimSpace(in.ChannelName)
	now := time.Now()
	switch {
	case in.ChannelID == "" || in.ChannelType == "" || in.ChannelName == "" || in.Title == "":
		badRequest(w, r, "channelType, channelId, channelName and title are required")
		return
	case len(in.ChannelID) > 400 || len(in.ChannelType) > 32 || utf8.RuneCountInString(in.ChannelName) > 120 || utf8.RuneCountInString(in.Title) > 200:
		badRequest(w, r, "too long")
		return
	case !in.End.After(in.Start) || in.End.Sub(in.Start) > 24*time.Hour || in.Start.After(now.Add(8*24*time.Hour)):
		badRequest(w, r, "invalid start or end")
		return
	case !in.Start.After(now):
		writeError(w, r, http.StatusConflict, "already_started", "Este programa já começou")
		return
	}
	if len(in.ChannelLogo) > 400 || !strings.HasPrefix(in.ChannelLogo, "https://") {
		in.ChannelLogo = ""
	}
	ctx := r.Context()
	list, err := s.Store.Reminders(ctx, owner(r), now)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if len(list) >= maxReminders {
		writeError(w, r, http.StatusConflict, "too_many", "Você já tem muitos avisos marcados. Tire algum antes.")
		return
	}
	st, err := s.Library.GetSettings(ctx, owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	in.ProfileID, in.MinutesBefore, in.Sent = owner(r), st.TVReminderMinutes, false
	in.Start, in.End = in.Start.UTC().Truncate(time.Second), in.End.UTC().Truncate(time.Second)
	if err := s.Store.SaveReminder(ctx, &in); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"reminder": in})
}

func (s *Server) handleDeleteReminder(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err := s.Store.DeleteReminder(r.Context(), owner(r), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			writeError(w, r, http.StatusNotFound, "not_found", "Aviso não encontrado")
			return
		}
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
