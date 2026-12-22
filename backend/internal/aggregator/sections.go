package aggregator

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/routing"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Sections of the app. Every catalog of every add-on lands in one of them, so
// the client only sees "Filmes", "Séries", "Anime" and "TV ao vivo", never
// add-ons. The super admin can force an add-on into a section.
const (
	SectionMovies = "movie"
	SectionSeries = "series"
	SectionAnime  = "anime"
	SectionTV     = "tv"
	SectionOther  = "other"
	// sectionAudio: radio stations, music and podcasts. Vision does not offer
	// them: their catalogs never reach the client (lists, home or search).
	sectionAudio = "audio"
)

// SectionInfo describes a section for the navigation.
type SectionInfo struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Live     bool   `json:"live"` // channels: open straight in the player, no details page
	Catalogs int    `json:"catalogs"`
	Addons   int    `json:"addons"`
}

// SectionOrder is the order of the navigation.
var SectionOrder = []SectionInfo{
	{ID: SectionMovies, Name: "Filmes"},
	{ID: SectionSeries, Name: "Séries"},
	{ID: SectionAnime, Name: "Anime"},
	{ID: SectionTV, Name: "TV ao vivo", Live: true},
	{ID: SectionOther, Name: "Mais"},
}

// ValidSection tells whether s can be forced by the super admin.
func ValidSection(s string) bool {
	switch s {
	case SectionMovies, SectionSeries, SectionAnime, SectionTV, SectionOther:
		return true
	}
	return false
}

// IsLiveSection tells whether items of the section are channels.
func IsLiveSection(s string) bool { return s == SectionTV }

var liveTypes = map[string]bool{
	"tv": true, "channel": true, "channels": true, "events": true, "event": true, "sport": true, "sports": true,
	"live": true, "livetv": true, "live tv": true, "iptv": true, "kick": true, "twitch": true,
}

var audioTypes = map[string]bool{"radio": true, "radios": true, "music": true, "audio": true, "podcast": true, "podcasts": true}

func contains(s string, words ...string) bool {
	for _, w := range words {
		if strings.Contains(s, w) {
			return true
		}
	}
	return false
}

// animeAddon: add-ons whose catalogs are all anime, even typed movie/series.
func animeAddon(a addons.Installed) bool {
	id := strings.ToLower(a.Manifest.ID + " " + a.RegistryID + " " + a.Manifest.Name)
	return contains(id, "kitsu", "anime", "myanimelist", "anilist", "anidb", "crunchyroll")
}

// youtubeAddon: YouTube "channels" are not live TV.
func youtubeAddon(a addons.Installed) bool {
	id := strings.ToLower(a.Manifest.ID + " " + a.RegistryID + " " + a.Manifest.Name)
	return contains(id, "youtube", "youtubio", "stremiochannels")
}

// SectionOf decides the section of a catalog: the super admin's choice for
// the add-on first, then what the catalog itself says (type, id and name).
func SectionOf(a addons.Installed, c stremio.Catalog) string {
	if a.Section != "" && ValidSection(a.Section) {
		return a.Section
	}
	typ := strings.ToLower(strings.TrimSpace(c.Type))
	text := strings.ToLower(c.ID + " " + c.Name)
	switch {
	case audioTypes[typ] || contains(text, "radio", "rádio", "shoutcast", "estações"):
		return sectionAudio
	case typ == "anime":
		return SectionAnime
	case liveTypes[typ]:
		if youtubeAddon(a) {
			return SectionOther
		}
		return SectionTV
	case typ == "movie" || typ == "series":
		if animeAddon(a) || contains(text, "anime") {
			return SectionAnime
		}
		return typ
	}
	return SectionOther
}

// Sections lists the sections that have at least one catalog, in order.
func Sections(list []addons.Installed) []SectionInfo {
	cats := map[string]int{}
	addonsIn := map[string]map[string]bool{}
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			s := SectionOf(a, c)
			cats[s]++
			if addonsIn[s] == nil {
				addonsIn[s] = map[string]bool{}
			}
			addonsIn[s][a.Key] = true
		}
	}
	out := []SectionInfo{}
	for _, s := range SectionOrder {
		if cats[s.ID] == 0 {
			continue
		}
		s.Catalogs, s.Addons = cats[s.ID], len(addonsIn[s.ID])
		out = append(out, s)
	}
	return out
}

// inSection filters catalogs by section ("" keeps all but audio; "home" keeps
// what the home screen shows: movies, series and anime).
func inSection(a addons.Installed, c stremio.Catalog, section string) bool {
	switch section {
	case "":
		return SectionOf(a, c) != sectionAudio
	case sectionAudio:
		return false
	case "home":
		s := SectionOf(a, c)
		return s == SectionMovies || s == SectionSeries || s == SectionAnime
	}
	return SectionOf(a, c) == section
}

// ChannelMatch is the same channel found in another add-on.
type ChannelMatch struct {
	Addon addons.Installed
	Meta  stremio.MetaPreview
	Score float64 // 0..1 name similarity
}

var channelNoise = map[string]bool{
	"hd": true, "fhd": true, "uhd": true, "sd": true, "4k": true, "hevc": true, "h265": true, "live": true, "ao": true,
	"vivo": true, "aovivo": true, "online": true, "24h": true, "24/7": true, "canal": true, "channel": true, "tv": false,
	"br": true, "brasil": false, "1080p": true, "720p": true, "480p": true, "360p": true, "270p": true, "backup": true, "alt": true,
}

// NormalizeChannel reduces a channel name to its comparable words:
// "Globo SP (HD) ⁽ᴬᴼ ⱽᴵⱽᴼ⁾" → "globo sp".
func NormalizeChannel(name string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		case strings.ContainsRune("áàâãä", r):
			b.WriteRune('a')
		case strings.ContainsRune("éèêë", r):
			b.WriteRune('e')
		case strings.ContainsRune("íìîï", r):
			b.WriteRune('i')
		case strings.ContainsRune("óòôõö", r):
			b.WriteRune('o')
		case strings.ContainsRune("úùûü", r):
			b.WriteRune('u')
		case r == 'ç':
			b.WriteRune('c')
		case r == '+' || r == '&':
			b.WriteRune(r)
		default:
			b.WriteRune(' ')
		}
	}
	words := []string{}
	for _, w := range strings.Fields(b.String()) {
		if !channelNoise[w] {
			words = append(words, w)
		}
	}
	return strings.Join(words, " ")
}

// ChannelSimilarity compares two channel names (0..1).
func ChannelSimilarity(a, b string) float64 {
	na, nb := NormalizeChannel(a), NormalizeChannel(b)
	if na == "" || nb == "" {
		return 0
	}
	if na == nb {
		return 1
	}
	if strings.ReplaceAll(na, " ", "") == strings.ReplaceAll(nb, " ", "") {
		return 0.95
	}
	wa, wb := strings.Fields(na), strings.Fields(nb)
	set := map[string]bool{}
	for _, w := range wa {
		set[w] = true
	}
	common := 0
	for _, w := range wb {
		if set[w] {
			common++
		}
	}
	short := min(len(wa), len(wb))
	long := max(len(wa), len(wb))
	if common == 0 {
		return 0
	}
	// Every word of the shorter name is in the longer one ("Globo" ~ "Globo SP"):
	// close, but a regional variant may be a different channel.
	if common == short {
		return 0.6 + 0.3*float64(short)/float64(long)
	}
	return 0.6 * float64(common) / float64(long)
}

// SameChannel looks for a channel/station called name in the other add-ons of
// the section: in their search catalogs and in the first page of their
// catalogs (usually already in the cache). Used to switch to another source
// of the same channel when one stops working.
func (g *Aggregator) SameChannel(ctx context.Context, list []addons.Installed, section, name, excludeAddon string, limit int) []ChannelMatch {
	if strings.TrimSpace(name) == "" {
		return nil
	}
	search := []stremio.ExtraValue{{Name: "search", Value: name}}
	var jobs []catalogJob
	for _, a := range list {
		if a.Key == excludeAddon {
			continue
		}
		for _, c := range a.Manifest.Catalogs {
			if !inSection(a, c, section) {
				continue
			}
			switch {
			case c.IsExtraSupported(search):
				jobs = append(jobs, catalogJob{addon: a, catalog: c, extra: search})
			case c.IsExtraSupported(nil):
				jobs = append(jobs, catalogJob{addon: a, catalog: c})
			}
		}
	}
	if len(jobs) == 0 {
		return nil
	}
	rows := g.runCatalogs(ctx, jobs, 0, 3*time.Second, 0)
	byAddon := map[string]ChannelMatch{}
	for i, r := range rows {
		for _, m := range r.Items {
			sc := ChannelSimilarity(name, m.Name)
			if sc < 0.75 {
				continue
			}
			a := jobs[i].addon
			if m.Type == "" {
				m.Type = jobs[i].catalog.Type
			}
			if cur, ok := byAddon[a.Key]; !ok || sc > cur.Score {
				byAddon[a.Key] = ChannelMatch{Addon: a, Meta: m, Score: sc}
			}
		}
	}
	out := make([]ChannelMatch, 0, len(byAddon))
	for _, m := range byAddon {
		out = append(out, m)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		return out[i].Addon.Position < out[j].Addon.Position
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// StreamsOf asks one add-on for the streams of one item (used for the
// fallback sources of a channel).
func (g *Aggregator) StreamsOf(ctx context.Context, a addons.Installed, typ, id string) ([]stremio.Stream, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceStream, Type: typ, ID: id}
	if !a.Manifest.IsResourceSupported(p) {
		return nil, ErrUnsupported
	}
	cctx, cancel := context.WithTimeout(ctx, g.timeout)
	defer cancel()
	t0 := time.Now()
	var r stremio.StreamsResponse
	err := g.client.Get(cctx, a.TransportURL, p, &r)
	out := []stremio.Stream{}
	for _, s := range r.Streams {
		if s.URL != "" || s.InfoHash != "" || s.YtID != "" {
			out = append(out, s)
		}
	}
	observe(g.Router, a, routing.Kind(typ), routing.SourceRequest, time.Since(t0), err, out)
	return out, err
}

// FirstCatalogs keeps, of each add-on, only its first n board catalogs of the
// section (the live TV highlights: one add-on with 80 catalogs does not fill
// the screen). The add-ons are copied; the list given is not changed.
func FirstCatalogs(list []addons.Installed, section string, n int) []addons.Installed {
	out := make([]addons.Installed, 0, len(list))
	for _, a := range list {
		var keep []stremio.Catalog
		for _, c := range a.Manifest.Catalogs {
			if len(keep) < n && inSection(a, c, section) && c.IsExtraSupported(nil) {
				keep = append(keep, c)
			}
		}
		if len(keep) == 0 {
			continue
		}
		m := *a.Manifest
		m.Catalogs = keep
		a.Manifest = &m
		out = append(out, a)
	}
	return out
}
