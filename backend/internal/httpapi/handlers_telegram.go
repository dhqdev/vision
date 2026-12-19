package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"

	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/telegram"
)

// Arquivo no Telegram: painel (resumo, ajustes, arquivar, reenviar, apagar) e
// a reprodução por trechos.

func (s *Server) telegramOn(w http.ResponseWriter, r *http.Request) bool {
	if s.Telegram == nil {
		writeError(w, r, http.StatusServiceUnavailable, "telegram_off", "o arquivo do Telegram não está configurado")
		return false
	}
	return true
}

func (s *Server) handleTelegramSummary(w http.ResponseWriter, r *http.Request) {
	if !s.telegramOn(w, r) {
		return
	}
	sum, err := s.Telegram.Summary(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, sum)
}

func (s *Server) handleTelegramSettings(w http.ResponseWriter, r *http.Request) {
	if !s.telegramOn(w, r) {
		return
	}
	var in struct {
		Enabled     *bool `json:"enabled"`
		LimitMbps   *int  `json:"limitMbps"`
		OnlyIdle    *bool `json:"onlyIdle"`
		Auto        *bool `json:"auto"`
		AutoMinutes *int  `json:"autoMinutes"`
		Bot         *bool `json:"bot"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if _, err := s.Telegram.Update(r.Context(), in.Enabled, in.LimitMbps, in.OnlyIdle, in.Auto, in.AutoMinutes, in.Bot); err != nil {
		s.fail(w, r, err)
		return
	}
	s.handleTelegramSummary(w, r)
}

// handleTelegramCredentials saves the bot, the channel and the MTProto pair
// typed in the panel (checked with Telegram first) and reconnects.
func (s *Server) handleTelegramCredentials(w http.ResponseWriter, r *http.Request) {
	if !s.telegramOn(w, r) {
		return
	}
	var in telegram.CredentialsInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	err := s.Telegram.SaveCredentials(r.Context(), in)
	var bad *telegram.ErrInvalid
	switch {
	case errors.As(err, &bad):
		writeError(w, r, http.StatusUnprocessableEntity, "telegram_invalid", bad.Msg)
		return
	case err != nil:
		writeError(w, r, http.StatusBadGateway, "telegram_unreachable", err.Error())
		return
	}
	s.Log.Info("telegram credentials saved from the panel", "by", principal(r).UserID, "clear", in.Clear)
	s.handleTelegramSummary(w, r)
}

func (s *Server) handleTelegramCheck(w http.ResponseWriter, r *http.Request) {
	if !s.telegramOn(w, r) {
		return
	}
	if err := s.Telegram.Check(r.Context()); err != nil {
		writeError(w, r, http.StatusBadGateway, "telegram_unreachable", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleTelegramArchive(w http.ResponseWriter, r *http.Request) {
	if !s.telegramOn(w, r) {
		return
	}
	var in struct {
		Type     string          `json:"type"`
		ID       string          `json:"id"`
		VideoID  string          `json:"videoId"`
		Title    string          `json:"title"`
		Category string          `json:"category"`
		Poster   string          `json:"poster"`
		Stream   json.RawMessage `json:"stream"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	f, queued, err := s.Telegram.Enqueue(r.Context(), telegram.Request{
		ItemType: in.Type, ItemID: in.ID, VideoID: in.VideoID, Title: in.Title, Category: in.Category,
		Poster: in.Poster, Source: in.Stream, CreatedBy: principal(r).Email,
	})
	if errors.Is(err, telegram.ErrDisabled) {
		writeError(w, r, http.StatusServiceUnavailable, "telegram_off", err.Error())
		return
	}
	if err != nil {
		badRequest(w, r, err.Error())
		return
	}
	status := http.StatusOK
	if queued {
		status = http.StatusAccepted
	}
	writeJSON(w, status, map[string]any{"file": f, "queued": queued})
}

func telegramID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		badRequest(w, r, "invalid id")
		return 0, false
	}
	return id, true
}

func (s *Server) handleTelegramRetry(w http.ResponseWriter, r *http.Request) {
	id, ok := telegramID(w, r)
	if !ok || !s.telegramOn(w, r) {
		return
	}
	if err := s.Telegram.Retry(r.Context(), id); err != nil {
		if errors.Is(err, store.ErrNotFound) {
			s.fail(w, r, err)
			return
		}
		writeError(w, r, http.StatusConflict, "busy", err.Error())
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleTelegramDelete(w http.ResponseWriter, r *http.Request) {
	id, ok := telegramID(w, r)
	if !ok || !s.telegramOn(w, r) {
		return
	}
	if err := s.Telegram.Remove(r.Context(), id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleTelegramStream plays an archived video (signed URL, Range).
func (s *Server) handleTelegramStream(w http.ResponseWriter, r *http.Request) {
	id, ok := telegramID(w, r)
	if !ok {
		return
	}
	if s.Telegram == nil {
		writeError(w, r, http.StatusServiceUnavailable, "telegram_off", "o arquivo do Telegram não está configurado")
		return
	}
	s.Telegram.ServeFile(w, r, id)
}

// telegramStream is the archived copy offered first in the list of sources.
func (s *Server) telegramStream(r *http.Request, typ, videoID string, opts streaming.DescribeOptions) *StreamItem {
	if s.Telegram == nil {
		return nil
	}
	f, ok := s.Telegram.Archived(r.Context(), typ, videoID)
	if !ok {
		return nil
	}
	quality := ""
	switch h := max(f.Height, f.Width*9/16); {
	case h >= 2000:
		quality = "4K"
	case h >= 1000:
		quality = "1080p"
	case h >= 700:
		quality = "720p"
	case h > 0:
		quality = "480p"
	}
	title := f.Title
	if quality != "" {
		title += "\n" + quality
	}
	if f.SizeBytes > 0 {
		title += fmt.Sprintf(" · %.1f GB", float64(f.SizeBytes)/(1<<30))
	}
	st := stremio.Stream{Name: "Vision\nArquivo", Title: title, URL: streaming.TelegramPrefix + strconv.FormatInt(f.ID, 10)}
	st.BehaviorHints.Filename = "video.mp4"
	pb := s.Signer.Describe(st, opts)
	info := streaming.ParseInfo(st)
	info.Size, info.Provider = f.SizeBytes, "Telegram"
	if quality != "" {
		info.Quality = quality
	}
	return &StreamItem{
		Addon:  aggregator.AddonRef{Key: "vision-telegram", ID: "vision.telegram", Name: "Arquivo do Vision"},
		Stream: st, Playback: pb, Info: info, Playable: true, Score: 1000,
	}
}
