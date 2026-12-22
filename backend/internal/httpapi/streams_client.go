package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"slices"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Audio versions offered to the viewer.
const (
	audioDubbed = "dublado"   // Brazilian Portuguese audio
	audioSubbed = "legendado" // original audio, with Portuguese subtitles turned on
)

// telegramKey is Vision's own archive: not an add-on, nothing to hide.
const telegramKey = "vision-telegram"

// audioOf tells whether a stream has Portuguese audio. "Dual áudio" counts
// when nothing points to another pair of languages (Hindi/English releases
// also say "dual"), or when the add-on itself is Brazilian.
func audioOf(info streaming.Info, addonID string) string {
	if slices.Contains(info.Languages, "pt-BR") {
		return audioDubbed
	}
	if info.Dual {
		if e, ok := addons.CuratedByID(addonID); ok && slices.Contains(e.Languages, "pt-BR") {
			return audioDubbed
		}
		foreign := false
		for _, l := range info.Languages {
			if l != "en" && l != "pt" && l != "pt-BR-sub" && l != "multi" {
				foreign = true
			}
		}
		if !foreign {
			return audioDubbed
		}
	}
	return audioSubbed
}

// otherLangs are the audio languages a viewer can pick besides Portuguese and
// the original audio, in the order they are tried when a release has several.
var otherLangs = []string{"es", "fr", "it", "de", "ja", "ko", "hi", "ru", "zh", "pt"}

// langOf is the audio language of a source as the viewer picks it: "pt-BR"
// (dubbed), another language named in the release (es, fr, en...), or
// "original" (the film's own audio, with Portuguese subtitles).
func langOf(it StreamItem) string {
	if it.Audio == audioDubbed {
		return "pt-BR"
	}
	has := func(l string) bool {
		return slices.Contains(it.Info.Languages, l) || (l == "es" && slices.Contains(it.Info.Languages, "es-MX"))
	}
	for _, l := range otherLangs {
		if has(l) {
			return l
		}
	}
	if has("en") {
		return "en"
	}
	return "original"
}

// audioLangs are all the audio languages a source names, as the viewer picks
// them: Portuguese for a dubbed one, then each language of a multi-audio
// release (🇬🇧 / 🇪🇸 / 🇫🇷...). The player uses them to pick the right track
// of the file: the default track of a multi-audio release is often another.
func audioLangs(it StreamItem) []string {
	out := []string{}
	add := func(l string) {
		if l != "" && !slices.Contains(out, l) {
			out = append(out, l)
		}
	}
	if it.Audio == audioDubbed {
		add("pt-BR")
	}
	for _, l := range it.Info.Languages {
		switch l {
		case "multi", "pt-BR-sub":
			continue
		case "es-MX":
			l = "es"
		}
		add(l)
	}
	return out
}

// knownLang tells whether a language can be asked for (?lang= or the settings).
func knownLang(l string) bool {
	return l == "en" || slices.Contains(otherLangs, l)
}

// bestOfLang returns the index of the best playable stream in a language, or -1.
// A release made for that language comes first; one that only carries it
// among others (multi-audio) counts less, and the more languages it has, the
// less: its default track is likely another one, and the player has to
// convert it to switch.
func bestOfLang(items []StreamItem, lang string) int {
	best, bestKey := -1, 0.0
	for i := range items {
		it := &items[i]
		if !it.Playable {
			continue
		}
		key := it.Score
		switch {
		case it.Lang == lang:
		case knownLang(lang) && slices.Contains(it.Langs, lang):
			key -= 30
		default:
			continue
		}
		if n := len(it.Langs); n > 2 {
			key -= float64(n-2) * 3
		}
		if best < 0 || key > bestKey {
			best, bestKey = i, key
		}
	}
	return best
}

// hasLang tells whether a source can play in a language: its own, or one of
// the tracks a multi-audio release names.
func hasLang(it StreamItem, lang string) bool {
	return it.Lang == lang || (knownLang(lang) && slices.Contains(it.Langs, lang))
}

// preferredLang is a language other than Portuguese and the original audio
// that the viewer asked for (?lang=) or keeps in the settings, or "".
func preferredLang(r *http.Request, setting string) string {
	if l := r.URL.Query().Get("lang"); knownLang(l) {
		return l
	}
	if r.URL.Query().Get("audio") != "" {
		return ""
	}
	if knownLang(setting) {
		return setting
	}
	return ""
}

// qualityName is the quality as a viewer says it.
func qualityName(info streaming.Info) string {
	switch {
	case info.Resolution >= 2160:
		return "4K"
	case info.Resolution >= 1080:
		return "Full HD"
	case info.Resolution >= 720:
		return "HD"
	case info.Resolution > 0:
		return "SD"
	}
	return ""
}

// streamLabel is the one line a viewer sees for a source: "Full HD · Dublado
// · 2,1 GB". Live channels only get their quality.
func streamLabel(it StreamItem, live bool) string {
	parts := []string{}
	if q := qualityName(it.Info); q != "" {
		parts = append(parts, q)
	}
	if len(it.Info.HDR) > 0 {
		parts = append(parts, "HDR")
	}
	switch it.Audio {
	case audioDubbed:
		parts = append(parts, "Dublado")
	case audioSubbed:
		parts = append(parts, "Legendado")
	}
	if !live {
		if it.Info.Size > 0 {
			parts = append(parts, humanSize(it.Info.Size))
		}
	}
	if len(parts) == 0 {
		if it.Playback.Kind == streaming.KindYouTube {
			return "Vídeo do YouTube"
		}
		if live {
			return "Ao vivo"
		}
		return "Vídeo"
	}
	out := parts[0]
	for _, p := range parts[1:] {
		out += " · " + p
	}
	return out
}

// humanSize writes a size the Brazilian way (1,5 GB).
func humanSize(n int64) string {
	const gb, mb = 1_000_000_000, 1_000_000
	if n >= gb {
		v := fmt.Sprintf("%.1f GB", float64(n)/gb)
		return commaDecimal(v)
	}
	return fmt.Sprintf("%d MB", (n+mb/2)/mb)
}

func commaDecimal(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c == '.' {
			b[i] = ','
		}
	}
	return string(b)
}

// bestOf returns the index of the best playable stream of an audio version,
// or -1.
func bestOf(items []StreamItem, audio string) int {
	best := -1
	for i := range items {
		if !items[i].Playable || items[i].Audio != audio {
			continue
		}
		if best < 0 || items[i].Score > items[best].Score {
			best = i
		}
	}
	return best
}

// preferredAudio is the version the viewer asked for (?audio=) or keeps in
// the settings (audioLanguage "pt-BR" = dubbed, "original" = subtitled).
func preferredAudio(r *http.Request, setting string) string {
	switch r.URL.Query().Get("audio") {
	case audioDubbed:
		return audioDubbed
	case audioSubbed:
		return audioSubbed
	}
	switch setting {
	case "pt-BR", "pt", audioDubbed:
		return audioDubbed
	case "original", audioSubbed:
		return audioSubbed
	}
	return ""
}

// sealedRef is what StreamItem.Ref carries: the original stream and the audio
// the server found for it (the add-on counts, and the client cannot see it).
type sealedRef struct {
	Stream stremio.Stream `json:"s"`
	Audio  string         `json:"a,omitempty"`
}

// openRef reads a StreamItem.Ref back: the stream (JSON) and its audio.
// Refs sealed before the audio was added hold the bare stream.
func (s *Server) openRef(ref string) (json.RawMessage, string, bool) {
	b, err := s.Signer.Open(ref)
	if err != nil {
		return nil, "", false
	}
	var w struct {
		Stream json.RawMessage `json:"s"`
		Audio  string          `json:"a"`
	}
	if json.Unmarshal(b, &w) == nil && len(w.Stream) > 0 && w.Stream[0] == '{' {
		return w.Stream, w.Audio, true
	}
	return b, "", true
}

// seesSources tells whether the caller may see where videos come from
// (add-on names, P2P, counts): only the super admin. Everyone else gets the
// clean view of the client app.
func seesSources(r *http.Request) bool { return principal(r).IsSuperAdmin() }

// clientItem strips from a stream everything that tells where it comes from:
// add-on name and logo, release name, tracker, file name, debrid service.
// The add-on key becomes an opaque alias the player can still report back.
func (s *Server) clientItem(it StreamItem) StreamItem {
	if it.Addon.Key != telegramKey {
		it.Addon = aggregator.AddonRef{Key: s.Signer.Alias(it.Addon.Key)}
	} else {
		it.Addon = aggregator.AddonRef{Key: telegramKey}
	}
	if b, err := json.Marshal(sealedRef{Stream: it.Stream, Audio: it.Audio}); err == nil && len(b) < 16<<10 {
		it.Ref = s.Signer.Seal(b)
	}
	hints := stremio.StreamBehaviorHints{NotWebReady: it.Stream.BehaviorHints.NotWebReady}
	if g := it.Stream.BehaviorHints.BingeGroup; g != "" {
		hints.BingeGroup = s.Signer.Alias(g)
	}
	it.Stream = stremio.Stream{Name: it.Label, BehaviorHints: hints}
	it.Info.Provider, it.Info.Filename, it.Info.Debrid = "", "", ""
	it.Info.Seeders = 0
	it.Playback.Trackers = nil
	for i := range it.Subtitles {
		it.Subtitles[i].Addon = nil
		it.Subtitles[i].Label = ""
	}
	return it
}

// addonKeyOf resolves a key the player reported: the real key (super admin)
// or its alias (clients).
func (s *Server) addonKeyOf(list []addons.Installed, reported string) (addons.Installed, bool) {
	for _, a := range list {
		if a.Key == reported || s.Signer.Alias(a.Key) == reported {
			return a, true
		}
	}
	return addons.Installed{}, false
}

// isLiveType tells the live types (channels, events): no audio
// versions, no file size.
func isLiveType(typ string) bool {
	switch typ {
	case "tv", "channel", "events":
		return true
	}
	return false
}
