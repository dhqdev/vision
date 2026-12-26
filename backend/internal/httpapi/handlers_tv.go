package httpapi

import (
	"net/http"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/epg"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

// tvCategory is a group of channels on the live TV screen.
type tvCategory struct {
	ID   string
	Name string
	// name: words in the channel name; genre: words in the add-on genres.
	name, genre *regexp.Regexp
}

// The categories, in the order the screen shows them. A channel goes to the
// first one that matches its name, then the first that matches its genres.
var tvCategories = []tvCategory{
	{ID: "abertos", Name: "Canais abertos",
		genre: regexp.MustCompile(`(?i)(tv aberta|abertos?\b|broadcast|local)`),
		name:  regexp.MustCompile(`(?i)^(tv )?(globo|sbt|record|band|bandeirantes|rede ?tv|redetv|tv cultura|cultura|tv brasil|gazeta|tv gazeta|tv aparecida|rede vida|cancao nova|canção nova|tv camara|tv câmara|tv senado|rede minas|tv escola|futura|tv justica|tv justiça|novo tempo|rit|tv diario|tv diário|tv tribuna|tv verdes mares|tv anhanguera|nsc|rbs|tv bahia|tv globo)\b`)},
	{ID: "esportes", Name: "Esportes",
		name:  regexp.MustCompile(`(?i)\b(espn|sportv|premiere|combate|band ?sports|fox ?sports|dazn|nba|nfl|ufc|futebol|esporte|sports?|tnt sports|xsports|canal do inter|fight|golf|tennis|racing|f1|motorsport|eleven)\b`),
		genre: regexp.MustCompile(`(?i)(sport|esporte|futebol|football|soccer)`)},
	{ID: "noticias", Name: "Notícias",
		name:  regexp.MustCompile(`(?i)\b(news|globonews|globo news|cnn|record news|band ?news|jovem pan|cbn|bloomberg|euronews|al jazeera|bbc world|sky news|france 24|dw|cnbc|notícias|noticias|jornal)\b`),
		genre: regexp.MustCompile(`(?i)(news|not[ií]cia|jornal)`)},
	{ID: "filmes", Name: "Filmes",
		name:  regexp.MustCompile(`(?i)\b(telecine|hbo|megapix|cinemax|space|paramount|star channel|amc|tcm|cine|cinema|filmes?|movies?|studio universal|canal brasil|prime box)\b|^tnt$`),
		genre: regexp.MustCompile(`(?i)(movie|film|cinema)`)},
	{ID: "series", Name: "Séries",
		name:  regexp.MustCompile(`(?i)\b(warner|sony|axn|universal|fx|tnt s[eé]ries|a ?e|a&e|lifetime|series|séries|sitcom|comedy central)\b`),
		genre: regexp.MustCompile(`(?i)(series|s[eé]rie|drama|sitcom|comedy|com[eé]dia)`)},
	{ID: "infantil", Name: "Infantil",
		name:  regexp.MustCompile(`(?i)\b(cartoon|disney|nick|nickelodeon|gloob|gloobinho|discovery kids|baby|kids|infantil|boomerang|tooncast|zoomoo|peppa|turma da m[oô]nica|anime)\b`),
		genre: regexp.MustCompile(`(?i)(kid|infantil|crian|children|animation|anima[cç])`)},
	{ID: "documentarios", Name: "Documentários",
		name:  regexp.MustCompile(`(?i)\b(discovery|history|h2|nat ?geo|national geographic|animal planet|science|investigation|id|smithsonian|curiosity|documentar)\b`),
		genre: regexp.MustCompile(`(?i)(document|science|ci[eê]ncia|nature|natureza|hist[oó]ria|history)`)},
	{ID: "variedades", Name: "Variedades",
		name:  regexp.MustCompile(`(?i)\b(gnt|multishow|tlc|home|food|casa|cozinha|viagem|travel|fashion|lifestyle|bis|off|woohoo|arte ?1|reality)\b|^e!`),
		genre: regexp.MustCompile(`(?i)(lifestyle|estilo de vida|entertainment|entreten|variedad|reality|culin|food|travel|viagem|general|geral|cultur|compras|shop|fam[ií]lia|family|educa|neg[oó]cios|business|carros|\bauto\b|ar livre|outdoor|relax|p[uú]blic|pol[ií]tic|legislat|previs[aã]o do tempo|weather)`)},
	{ID: "musica", Name: "Música",
		name:  regexp.MustCompile(`(?i)\b(mtv|vh1|music|m[uú]sica|hits|radio|r[aá]dio|clipes?|karaoke)\b`),
		genre: regexp.MustCompile(`(?i)(music|m[uú]sica)`)},
	{ID: "religiosos", Name: "Religiosos",
		name:  regexp.MustCompile(`(?i)\b(gospel|igreja|cat[oó]lica|evang[eé]lic|aparecida|rede vida|can[cç][aã]o nova|novo tempo|rit|tv universal|boa vontade|pai eterno)\b`),
		genre: regexp.MustCompile(`(?i)(relig|gospel|faith|f[eé]\b)`)},
}

const tvOther = "outros"

// matchOrder: the specific groups are tried before "abertos", so Band News
// goes to news and Band Sports to sports, while Band stays an open channel.
var matchOrder = []string{"esportes", "noticias", "abertos", "infantil", "series", "filmes", "documentarios", "musica", "religiosos", "variedades"}

func categoryOf(name string, genres []string) string {
	n := epg.Normalize(name)
	for _, id := range matchOrder {
		for _, c := range tvCategories {
			if c.ID == id && c.name != nil && (c.name.MatchString(n) || c.name.MatchString(name)) {
				return c.ID
			}
		}
	}
	g := strings.Join(genres, " ")
	if g != "" {
		for _, c := range tvCategories {
			if c.genre != nil && c.genre.MatchString(g) {
				return c.ID
			}
		}
	}
	return tvOther
}

// tvProgram is a show as the client sees it.
type tvProgram struct {
	Title       string    `json:"title"`
	Start       time.Time `json:"start"`
	End         time.Time `json:"end"`
	Category    string    `json:"category,omitempty"`
	Description string    `json:"description,omitempty"`
}

func toProgram(p *epg.Program) *tvProgram {
	if p == nil {
		return nil
	}
	return &tvProgram{Title: p.Title, Start: p.Start, End: p.End, Category: p.Category, Description: p.Description}
}

// tvChannel is a channel of the live TV screen: the same channel found in
// several add-ons is listed once (the player finds the others by name).
type tvChannel struct {
	stremio.MetaPreview
	Category string     `json:"category"`
	Brazil   bool       `json:"brazil,omitempty"`
	Now      *tvProgram `json:"now,omitempty"`
	Next     *tvProgram `json:"next,omitempty"`
	order    int
}

var (
	reNameJunk  = regexp.MustCompile(`(?i)\s*(\((\d{3,4}p|brazil|brasil|br|hd|fhd|uhd|4k|sd)\)|\[[^\]]*\])`)
	reNameStart = regexp.MustCompile(`^[^\p{L}\p{N}]+`)
)

// cleanChannelName is the name as a viewer reads it: "📺 CNN Brasil (1080p)
// [Not 24/7]" becomes "CNN Brasil".
func cleanChannelName(s string) string {
	s = reNameJunk.ReplaceAllString(s, "")
	s = reNameStart.ReplaceAllString(s, "")
	return strings.Join(strings.Fields(s), " ")
}

var reBrazil = regexp.MustCompile(`(?i)(\bbr\b|brasil|brazil|🇧🇷|\bsp\b|\brj\b|\bmg\b|\brs\b|\bpr\b|\bsc\b|\bba\b|\bpe\b|\bce\b)`)

// tvChannels lists every live channel of the enabled TV add-ons, once each,
// Brazilian channels with a guide first, and how many add-ons are still
// answering. ok is false when the error was already written.
func (s *Server) tvChannels(w http.ResponseWriter, r *http.Request) (channels []tvChannel, pending int, ok bool) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return nil, 0, false
	}
	rows := s.Agg.Board(r.Context(), list, "", aggregator.SectionTV, 200)
	if p := principal(r); p.Kids {
		rows = aggregator.KidsRows(rows, p.MaxAge)
	}
	brAddon := map[string]bool{}
	for _, a := range list {
		if e, ok := addons.CuratedByID(a.Manifest.ID); ok && slices.Contains(e.Languages, "pt-BR") {
			brAddon[a.Key] = true
		}
	}
	youtube := playsYouTube(r)
	seen := map[string]int{}
	channels = []tvChannel{}
	order := 0
	for _, row := range rows {
		if row.Pending {
			pending++
		}
		for _, m := range row.Items {
			if !youtube && worldtv.NeedsYouTube(m.ID) {
				continue
			}
			m.Name = cleanChannelName(m.Name)
			key := epg.Normalize(m.Name)
			if key == "" {
				continue
			}
			order++
			if i, dup := seen[key]; dup {
				c := &channels[i]
				if c.Logo == "" && c.Poster == "" {
					c.Logo, c.Poster = m.Logo, m.Poster
				}
				if len(c.Genres) == 0 {
					c.Genres = m.Genres
				}
				continue
			}
			c := tvChannel{MetaPreview: m.Preview(), order: order}
			c.Description = ""
			c.Category = categoryOf(m.Name, m.Genres)
			c.Brazil = brAddon[row.Addon.Key] || reBrazil.MatchString(m.Name) || (s.Guide != nil && s.Guide.Has(m.Name))
			if s.Guide != nil {
				cur, next := s.Guide.Now(m.Name)
				c.Now, c.Next = toProgram(cur), toProgram(next)
			}
			seen[key] = len(channels)
			channels = append(channels, c)
		}
	}
	// Brazilian channels with a guide first, then Brazilian, then the rest.
	rank := func(c tvChannel) int {
		switch {
		case c.Now != nil:
			return 0
		case c.Brazil:
			return 1
		}
		return 2
	}
	sort.SliceStable(channels, func(i, j int) bool {
		ri, rj := rank(channels[i]), rank(channels[j])
		if ri != rj {
			return ri < rj
		}
		return channels[i].order < channels[j].order
	})
	return channels, pending, true
}

// playsYouTube tells whether the screen can play YouTube's live videos (old
// TVs cannot): without it, the channels that only broadcast there stay out.
func playsYouTube(r *http.Request) bool { return r.URL.Query().Get("youtube") == "1" }

// worldTV is the list of channels by country, or nil when it is off, when the
// super admin switched its add-on off or on a kids profile (channels cannot be
// checked for age).
func (s *Server) worldTV(w http.ResponseWriter, r *http.Request) (list *worldtv.List, ok bool) {
	if !s.World.Enabled() || principal(r).Kids {
		return nil, true
	}
	installed, ok := s.enabledAddons(w, r)
	if !ok {
		return nil, false
	}
	if !slices.ContainsFunc(installed, func(a addons.Installed) bool { return a.Manifest.ID == worldtv.AddonID }) {
		return nil, true
	}
	return s.World, true
}

// countryChannels are the channels of a country, by name. Only Brazilian ones
// have a guide: abroad, a channel with the same name shows something else.
func (s *Server) countryChannels(world *worldtv.List, country string, youtube bool) []tvChannel {
	out := []tvChannel{}
	for _, c := range world.Of(country, youtube) {
		ch := tvChannel{MetaPreview: c.Meta(), Brazil: c.Country == "br"}
		ch.Category = categoryOf(c.Name, c.Genres)
		if ch.Brazil {
			ch.Description = "" // elsewhere it says the country, for the favorites
		}
		if ch.Brazil && s.Guide != nil {
			cur, next := s.Guide.Now(c.Name)
			ch.Now, ch.Next = toProgram(cur), toProgram(next)
		}
		out = append(out, ch)
	}
	return out
}

// handleTVCountry answers ?country=: one group with the channels of the
// country, in the same format as a category.
func (s *Server) handleTVCountry(w http.ResponseWriter, r *http.Request, country string) {
	world, ok := s.worldTV(w, r)
	if !ok {
		return
	}
	channels := []tvChannel{}
	if world != nil {
		channels = s.countryChannels(world, country, playsYouTube(r))
	}
	groups := []any{}
	if total := len(channels); total > 0 {
		from := min(queryInt(r, "skip", 0, 0, 100000), total)
		groups = append(groups, map[string]any{
			"id": country, "name": worldtv.CountryName(country), "count": total,
			"channels": channels[from:min(from+queryInt(r, "limit", 24, 1, 300), total)],
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"categories": groups, "total": len(channels), "pending": 0, "now": time.Now().UTC()})
}

// handleTVChannels lists the live channels by category, with what is on now
// and next (program guide).
func (s *Server) handleTVChannels(w http.ResponseWriter, r *http.Request) {
	if country := strings.ToLower(r.URL.Query().Get("country")); country != "" {
		s.handleTVCountry(w, r, country)
		return
	}
	channels, pending, ok := s.tvChannels(w, r)
	if !ok {
		return
	}
	type category struct {
		ID       string      `json:"id"`
		Name     string      `json:"name"`
		Count    int         `json:"count"`
		Channels []tvChannel `json:"channels"`
	}
	// The screen shows a row per category (?limit= per category); a category
	// page asks for one (?category=) with ?skip=. 6,000 channels are ~2 MB.
	only := r.URL.Query().Get("category")
	limit := queryInt(r, "limit", 24, 1, 300)
	skip := queryInt(r, "skip", 0, 0, 100000)
	byID := map[string]*category{}
	cats := []*category{}
	for _, c := range append(tvCategories, tvCategory{ID: tvOther, Name: "Outros canais"}) {
		cc := &category{ID: c.ID, Name: c.Name, Channels: []tvChannel{}}
		byID[c.ID] = cc
		cats = append(cats, cc)
	}
	for _, c := range channels {
		byID[c.Category].Channels = append(byID[c.Category].Channels, c)
	}
	out := make([]*category, 0, len(cats))
	for _, c := range cats {
		c.Count = len(c.Channels)
		if c.Count == 0 || (only != "" && c.ID != only) {
			continue
		}
		from := min(skip, c.Count)
		if only == "" {
			from = 0
		}
		c.Channels = c.Channels[from:min(from+limit, c.Count)]
		out = append(out, c)
	}
	countries := []worldtv.Country{}
	if only == "" {
		world, ok := s.worldTV(w, r)
		if !ok {
			return
		}
		if world != nil {
			countries = world.Countries(playsYouTube(r))
		}
	}
	var guide any
	if s.Guide.Enabled() {
		st := s.Guide.Status()
		guide = map[string]any{"channels": st.Channels, "updatedAt": st.UpdatedAt}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"categories": out, "countries": countries, "total": len(channels), "pending": pending, "guide": guide, "now": time.Now().UTC(),
	})
}

// handleTVGuide returns the schedule of channels, by name (?name=, up to 80
// times): from an hour ago to the next ~24 hours (?hours=, at most 30).
// "programs" is the first channel's, "channels" every one's.
func (s *Server) handleTVGuide(w http.ResponseWriter, r *http.Request) {
	names := []string{}
	for _, n := range r.URL.Query()["name"] {
		if n = strings.TrimSpace(n); n != "" && len(n) <= 120 && !slices.Contains(names, n) {
			names = append(names, n)
		}
	}
	if len(names) == 0 || len(names) > 80 {
		badRequest(w, r, "name is required (1 to 80 names, at most 120 characters each)")
		return
	}
	hours := queryInt(r, "hours", 24, 1, 30)
	now := time.Now()
	all := make(map[string][]tvProgram, len(names))
	for _, name := range names {
		progs := []tvProgram{}
		if s.Guide != nil {
			for _, p := range s.Guide.Schedule(name, now.Add(-time.Hour), now.Add(time.Duration(hours)*time.Hour)) {
				progs = append(progs, *toProgram(&p))
			}
		}
		all[name] = progs
	}
	writeJSON(w, http.StatusOK, map[string]any{"name": names[0], "programs": all[names[0]], "channels": all, "now": now.UTC()})
}
