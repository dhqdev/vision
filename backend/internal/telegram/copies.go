package telegram

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
)

// As cópias de um título: a que toca dublado e a que toca no áudio original
// costumam ser a mesma (o arquivo leva as duas faixas). Quando a fonte só tinha
// uma, o que alguém assiste no outro idioma ganha uma cópia a mais.

// AutoAfter is how much of a title someone has to watch for it to be archived.
const AutoAfter = 20 * time.Second

// A video that could not be sent goes back to the queue when somebody watches
// it again: from another source at once, from the same one after retryAfter.
// After autoTries failures in a row, only by hand.
var retryAfter = 30 * time.Minute // tests make it short

const autoTries = 5

// AutoArchive queues what people watch once they reach AutoAfter (when turned
// on). From then on it does not matter whether they keep watching: the upload
// goes on alone. A title that already plays from the channel in the version
// being watched is left alone.
func (s *Service) AutoArchive(ctx context.Context, q Request, watched time.Duration) {
	if !s.Active() || len(q.Source) == 0 || !s.Settings().Auto || watched < AutoAfter {
		return
	}
	if q.ItemType != "movie" && q.ItemType != "series" && q.ItemType != "anime" {
		return // live channels are not archived
	}
	if q.VideoID == "" {
		q.VideoID = q.ItemID
	}
	q.Version = cmp.Or(q.Version, store.AudioOriginal)
	rows, err := s.store.TelegramCopies(ctx, q.ItemType, q.VideoID)
	if err != nil {
		return
	}
	// Where the copy goes: the title's first one, else one of this version.
	content := contentID(q.ItemType, q.VideoID)
	for _, f := range rows {
		if f.MessageID > 0 && (f.AudioTrack(q.Version) >= 0 || f.AllAudio && sameSource(f.Source, q.Source)) {
			return // it plays, or this source has nothing else to give
		}
		if f.Status == store.TelegramPending || f.Status == store.TelegramSending {
			return // one at a time
		}
		if f.ContentID == content && f.MessageID > 0 {
			q.content = content + "|" + q.Version
		}
	}
	if q.content != "" {
		q.Title = strings.TrimSpace(q.Title) + " (" + versionName(q.Version) + ")"
	}
	for _, f := range rows {
		if f.ContentID != cmp.Or(q.content, content) {
			continue
		}
		if f.MessageID > 0 || f.Tries >= autoTries || sameSource(f.Source, q.Source) && time.Since(f.UpdatedAt) < retryAfter {
			return
		}
	}
	if _, _, err := s.Enqueue(ctx, q); err != nil && !errors.Is(err, ErrDisabled) {
		s.log.Debug("telegram: arquivar automático", "err", err)
	}
}

// contentID names a title: a film, or one episode.
func contentID(itemType, videoID string) string { return itemType + ":" + videoID }

// sameSource tells whether two streams are the same file: what a torrent or a
// link says about itself (seeders, for one) changes all the time.
func sameSource(a string, b json.RawMessage) bool {
	type source struct {
		InfoHash string `json:"infoHash"`
		FileIdx  *int   `json:"fileIdx"`
		URL      string `json:"url"`
	}
	var x, y source
	if json.Unmarshal([]byte(a), &x) != nil || json.Unmarshal(b, &y) != nil {
		return a == string(b)
	}
	idx := func(s source) int {
		if s.FileIdx == nil {
			return -1
		}
		return *s.FileIdx
	}
	if x.InfoHash != "" || y.InfoHash != "" {
		return strings.EqualFold(x.InfoHash, y.InfoHash) && idx(x) == idx(y)
	}
	return x.URL == y.URL && x.URL != ""
}

// Copies returns what the channel has of a video now, the best picture first.
func (s *Service) Copies(ctx context.Context, itemType, videoID string) []store.TelegramFile {
	if !s.Active() {
		return nil
	}
	rows, err := s.store.TelegramCopies(ctx, itemType, videoID)
	if err != nil {
		return nil
	}
	// One being sent again plays from its old messages until then.
	return slices.DeleteFunc(rows, func(f store.TelegramFile) bool { return f.MessageID <= 0 })
}

// languageNames is what people read (the bot, the message in the channel).
var languageNames = map[string]string{
	"pt": "Português", "en": "Inglês", "es": "Espanhol", "fr": "Francês", "de": "Alemão", "it": "Italiano", "ja": "Japonês", "ko": "Coreano",
	"zh": "Chinês", "ru": "Russo", "hi": "Hindi", "tr": "Turco", store.AudioOriginal: "Áudio original",
}

func languageName(code string) string {
	if n := languageNames[code]; n != "" {
		return n
	}
	return strings.ToUpper(code)
}

func versionName(version string) string {
	switch version {
	case "pt-BR":
		return "dublado"
	case store.AudioOriginal, "":
		return "legendado"
	}
	return strings.ToLower(languageName(version))
}

// Languages of old copies ------------------------------------------------------

// Linguist finds out the language of the audio of a video sent before it was
// kept in the row: the first track of its source, which was the one sent.
type Linguist func(ctx context.Context, f *store.TelegramFile) ([]string, error)

// SetLinguist sets who finds the language of the old copies (before Start).
func (s *Service) SetLinguist(l Linguist) { s.linguist = l }

// learnTries is how many times the language of an old copy is looked for.
const learnTries = 3

// learnAudio fills in the audio language of the old copies, one at a time and
// only while nobody watches (it may have to open the source): until then they
// are the last choice.
func (s *Service) learnAudio(ctx context.Context) {
	if s.linguist == nil || !s.Active() {
		return
	}
	list, err := s.store.TelegramWithoutAudio(ctx, learnTries)
	if err != nil {
		return
	}
	found := 0
	for i := range list {
		for s.watchingCached() {
			select {
			case <-ctx.Done():
				return
			case <-time.After(30 * time.Second):
			}
		}
		lctx, cancel := context.WithTimeout(ctx, 90*time.Second)
		audio, err := s.linguist(lctx, &list[i])
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			s.log.Debug("telegram: idioma da cópia antiga", "id", list[i].ID, "title", list[i].Title, "err", s.redact(err))
		} else {
			found++
		}
		_ = s.store.SetTelegramAudio(ctx, list[i].ID, audio)
	}
	if len(list) > 0 {
		s.log.Info("telegram: idioma das cópias antigas", "videos", len(list), "encontrados", found)
		s.tidy(ctx)
	}
}

// Copies that are of no use any more -----------------------------------------------

// tidyWait: a copy someone read this recently is not removed yet.
const tidyWait = 10 * time.Minute

// tidy removes the copies another one replaces: the same title, with every
// language they have and a picture as good. That is what is left when a title
// archived in one language is watched, and archived, in the other.
func (s *Service) tidy(ctx context.Context) {
	list, err := s.store.TelegramDuplicates(ctx)
	if err != nil {
		return
	}
	gone := map[int64]bool{}
	for i := range list {
		for j := range list {
			a, b := &list[i], &list[j]
			if a.ID == b.ID || gone[a.ID] || gone[b.ID] || a.ItemType != b.ItemType || a.VideoID != b.VideoID ||
				!replaces(a, b) || replaces(b, a) && a.ID < b.ID || s.readRecently(b.ID) {
				continue
			}
			if err := s.store.ReplaceTelegramFile(ctx, a.ID, b); err != nil {
				s.log.Warn("telegram: cópia repetida", "id", b.ID, "err", err)
				return
			}
			gone[b.ID] = true
			s.layouts.drop(b.ID)
			s.deleteParts(ctx, b.Pieces())
			s.log.Info("telegram: cópia repetida apagada", "id", b.ID, "title", b.Title, "audio", b.Audio, "fica", a.ID)
		}
	}
}

// replaces tells whether copy a serves everyone copy b does.
func replaces(a, b *store.TelegramFile) bool {
	if float64(a.Height) < float64(b.Height)*0.95 && float64(a.Width) < float64(b.Width)*0.95 {
		return false
	}
	own := slices.ContainsFunc(a.Audio, func(l string) bool { return l != "pt" })
	if len(b.Audio) == 0 { // not known: the dub or the original audio
		return own && slices.Contains(a.Audio, "pt")
	}
	for _, l := range b.Audio {
		if !slices.Contains(a.Audio, l) && !(l == store.AudioOriginal && own) {
			return false
		}
	}
	return true
}

// reading marks a video as being read until the returned func is called.
func (s *Service) reading(id int64) (done func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.reads == nil {
		s.reads = map[int64]*fileReads{}
	}
	r := s.reads[id]
	if r == nil {
		r = &fileReads{}
		s.reads[id] = r
	}
	r.now++
	return func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		r.now--
		r.last = time.Now()
	}
}

type fileReads struct {
	now  int // requests going on
	last time.Time
}

// forgetReads drops what readRecently does not need any more.
func (s *Service) forgetReads() {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, r := range s.reads {
		if r.now == 0 && time.Since(r.last) > tidyWait {
			delete(s.reads, id)
		}
	}
}

func (s *Service) readRecently(id int64) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.reads[id]
	return r != nil && (r.now > 0 || time.Since(r.last) < tidyWait)
}
