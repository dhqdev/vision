package httpapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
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
	var in telegram.SettingsPatch
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if _, err := s.Telegram.Update(r.Context(), in); err != nil {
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
		Original string          `json:"original"` // the title's own language, when known
		Stream   json.RawMessage `json:"stream"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	f, queued, err := s.Telegram.Enqueue(r.Context(), telegram.Request{
		ItemType: in.Type, ItemID: in.ID, VideoID: in.VideoID, Title: in.Title, Category: in.Category,
		Poster: in.Poster, Original: languageCode(in.Original), Source: in.Stream, CreatedBy: principal(r).Email,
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

var reLanguage = regexp.MustCompile(`^[a-z]{2,3}$`)

// languageCode keeps a language as TMDB writes it ("en", "ja"...), or "".
func languageCode(l string) string {
	if !reLanguage.MatchString(l) {
		return ""
	}
	return l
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

// telegramStreams are the archived copies of a video, offered first in the
// list of sources: one item for each audio version a copy plays (the dub, the
// original audio), so the viewer's own is chosen and starts without converting.
func (s *Server) telegramStreams(r *http.Request, typ, videoID string, opts streaming.DescribeOptions) []StreamItem {
	if s.Telegram == nil {
		return nil
	}
	var out []StreamItem
	for _, f := range s.Telegram.Copies(r.Context(), typ, videoID) {
		if len(f.Audio) == 0 {
			// Sent before the language was kept and not learnt yet: the last choice.
			it := s.telegramItem(&f, 0, opts)
			it.Score = 1
			out = append(out, it)
			continue
		}
		original := f.AudioTrack(store.AudioOriginal)
		for n, code := range f.Audio {
			it := s.telegramItem(&f, n, opts)
			it.Score = float64(1000 - len(out))
			if code != store.AudioOriginal {
				it.Info.Languages = []string{code}
			}
			if code == "pt" {
				it.Info.Languages = []string{"pt-BR"}
				it.Audio, it.Lang, it.Langs = audioDubbed, "pt-BR", []string{"pt-BR"}
				out = append(out, it)
				if n != original {
					continue
				}
			}
			it.Audio, it.Lang, it.Langs = audioSubbed, code, it.Info.Languages
			if n == original {
				it.Lang = "original"
			}
			out = append(out, it)
		}
	}
	return out
}

// telegramItem is an archived copy playing its audio track n.
func (s *Server) telegramItem(f *store.TelegramFile, n int, opts streaming.DescribeOptions) StreamItem {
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
	st := stremio.Stream{Name: "Vision\nArquivo", Title: title, URL: streaming.TelegramURL(f.ID, n)}
	st.BehaviorHints.Filename = "video.mp4"
	info := streaming.ParseInfo(st)
	info.Size, info.Provider, info.Languages, info.Dual = f.SizeBytes, "Telegram", nil, false
	if quality != "" {
		info.Quality = quality
	}
	return StreamItem{
		Addon:  aggregator.AddonRef{Key: telegramKey, ID: "vision.telegram", Name: "Arquivo do Vision"},
		Stream: st, Playback: s.Signer.Describe(st, opts), Info: info, Playable: true,
	}
}

// watchedVersion is the audio version of a title being watched, as the archive
// names it: what the player says, else what the source says of itself.
func watchedVersion(reported string, stream json.RawMessage) string {
	if reported == "pt" {
		return "pt-BR"
	}
	if reported == "pt-BR" || reported == store.AudioOriginal || knownLang(reported) {
		return reported
	}
	var st stremio.Stream
	if json.Unmarshal(stream, &st) != nil {
		return store.AudioOriginal
	}
	it := StreamItem{Info: streaming.ParseInfo(st)}
	it.Audio = audioOf(it.Info, "")
	return langOf(it)
}
