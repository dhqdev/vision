package httpapi

import (
	"context"
	"errors"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/phrase"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/tmdb"
)

func (s *Server) enabledAddons(w http.ResponseWriter, r *http.Request) ([]addons.Installed, bool) {
	list, err := s.Addons.Enabled(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return nil, false
	}
	return list, true
}

func (s *Server) handleTypes(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"types": aggregator.Types(list)})
}

// handleSections lists the sections of the app (Filmes, Séries, Anime, TV ao
// vivo, Rádio...) that have catalogs: the client navigation.
func (s *Server) handleSections(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	sections := aggregator.Sections(list)
	if principal(r).Kids {
		// Kids: sem TV ao vivo (os canais não têm como ser conferidos).
		kept := sections[:0]
		for _, sec := range sections {
			if sec.ID != aggregator.SectionTV {
				kept = append(kept, sec)
			}
		}
		sections = kept
	}
	writeJSON(w, http.StatusOK, map[string]any{"sections": sections})
}

func sectionParam(r *http.Request) string {
	return strings.ToLower(strings.TrimSpace(r.URL.Query().Get("section")))
}

func (s *Server) handleCatalogs(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"catalogs": aggregator.Catalogs(list, r.URL.Query().Get("type"), sectionParam(r))})
}

func (s *Server) handleBoard(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	limit := queryInt(r, "limit", 20, 1, 100)
	if n := queryInt(r, "perAddon", 0, 0, 50); n > 0 {
		list = aggregator.FirstCatalogs(list, sectionParam(r), n)
	}
	rows := s.Agg.QuickBoard(r.Context(), list, r.URL.Query().Get("type"), sectionParam(r), limit)
	if p := principal(r); p.Kids {
		rows = aggregator.KidsRows(rows, p.MaxAge)
	}
	pending := 0
	for _, row := range rows {
		if row.Pending {
			pending++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"rows": s.names.rows(aggregator.SlimRows(rows)), "pending": pending})
}

func (s *Server) handleCatalog(w http.ResponseWriter, r *http.Request) {
	a, err := s.Addons.Resolve(r.Context(), principal(r).UserID, r.PathValue("addon"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	typ, id := r.PathValue("type"), r.PathValue("id")
	var cat *stremio.Catalog
	for i := range a.Manifest.Catalogs {
		if c := a.Manifest.Catalogs[i]; c.Type == typ && c.ID == id {
			cat = &a.Manifest.Catalogs[i]
			break
		}
	}
	if cat == nil {
		writeError(w, r, http.StatusNotFound, "not_found", "catalog not found in this add-on")
		return
	}
	// Extras are sent in the order the catalog declares them (like stremio-core).
	q := r.URL.Query()
	var extra []stremio.ExtraValue
	for _, p := range cat.Extra {
		v := strings.TrimSpace(q.Get(p.Name))
		if v == "" {
			continue
		}
		if p.Name == "skip" {
			if n, err := strconv.Atoi(v); err != nil || n < 0 {
				badRequest(w, r, "skip must be a positive integer")
				return
			}
		}
		extra = append(extra, stremio.ExtraValue{Name: p.Name, Value: v})
	}
	if !cat.IsExtraSupported(extra) {
		badRequest(w, r, "missing or unsupported extra arguments for this catalog (required: "+strings.Join(requiredExtras(cat), ", ")+")")
		return
	}
	row, err := s.Agg.Catalog(r.Context(), *a, typ, id, extra)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if p := principal(r); p.Kids {
		row.Items = aggregator.KidsItems(row.Items, p.MaxAge)
	}
	slim := row.Slim()
	s.names.items(slim.Items)
	writeJSON(w, http.StatusOK, map[string]any{"row": slim, "catalog": cat, "extra": extra})
}

func requiredExtras(c *stremio.Catalog) []string {
	var out []string
	for _, p := range c.Extra {
		if p.IsRequired {
			out = append(out, p.Name)
		}
	}
	if len(out) == 0 {
		return []string{"none"}
	}
	return out
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" || len(query) > 200 {
		badRequest(w, r, "q must have between 1 and 200 characters")
		return
	}
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	limit, typ, section := queryInt(r, "limit", 50, 1, 100), r.URL.Query().Get("type"), sectionParam(r)
	p := principal(r)
	quick := r.URL.Query().Get("quick") == "true"
	ask := s.Agg.Search
	if quick {
		ask = s.Agg.QuickSearch
	}
	// "Filmes de terror dos anos 90", "filmes com Wagner Moura": what is asked for, when it is not just a name.
	wish, phrased := phrase.Parse(query, time.Now())
	// What the server already knows: titles seen in the catalogs, typos forgiven.
	known, corrected := s.Agg.Suggest(list, query, typ, section, suggestMax, kidsFilter(p))
	if phrased && wish.Clear {
		corrected = ""
	}
	queries := []string{query}
	if corrected != "" { // the add-ons rarely forgive a typo: ask them for the right name too
		queries = append(queries, corrected)
	}
	askTMDB := s.TMDB.Enabled() && typ != "tv" && typ != "channel" && section != aggregator.SectionTV
	// "filme do Homem-Aranha": they only know the name. The titles of a person come from TMDB, when it is there.
	if phrased && wish.Sure && !wish.Like && (!wish.Who || !askTMDB) {
		queries = append(queries, wish.Name)
	}
	var wg sync.WaitGroup
	answers := make([][]aggregator.CatalogRow, len(queries))
	refs := make([][]aggregator.Reference, len(queries))
	errs := make([]error, len(queries))
	budget := 2500 * time.Millisecond
	if quick {
		budget = 900 * time.Millisecond
	}
	for i, term := range queries {
		wg.Add(1)
		go func() { defer wg.Done(); answers[i] = ask(r.Context(), list, term, typ, section, limit) }()
		if askTMDB {
			wg.Add(1)
			go func() {
				defer wg.Done()
				ctx, cancel := context.WithTimeout(r.Context(), budget)
				defer cancel()
				refs[i], errs[i] = s.searchReferences(ctx, term, typ, section)
			}()
		}
	}
	var wished []aggregator.Reference
	var answer tmdb.Answer
	late := false // the wish's titles are still on their way
	if askTMDB {
		wg.Add(1)
		go func() {
			defer wg.Done()
			wait := budget
			if phrased { // the names found by the words of a request are not what was asked for: worth waiting
				wait = max(wait, 2*time.Second)
			}
			ctx, cancel := context.WithTimeout(r.Context(), wait)
			defer cancel()
			var err error
			if answer, err = s.TMDB.Wished(ctx, query, ofType(wish, typ, section), !phrased); err != nil {
				late, answer = quick && errors.Is(err, context.DeadlineExceeded), tmdb.Answer{}
				return // the search by name goes on without it
			}
			ref := aggregator.Reference{Person: true}
			switch {
			case !phrased:
			case wish.Clear || wish.Sure:
				ref.Wish = aggregator.Wished
			default:
				ref.Wish = aggregator.MaybeWished
			}
			for _, x := range answer.Titles {
				s.Agg.LearnNames(x.Type, x.ID, x.Names)
				for _, m := range searchPreviews([]tmdb.SearchItem{x}, typ, section) {
					ref.Meta, ref.TMDBID, ref.Names = m, x.TMDBID, x.Names
					wished = append(wished, ref)
				}
			}
		}()
	}
	wg.Wait()
	// save=false: busca ao vivo (enquanto se digita) não entra no histórico.
	if r.URL.Query().Get("save") != "false" {
		_ = s.Store.AddSearch(r.Context(), owner(r), query)
	}
	pending, sure := 0, askTMDB && section != aggregator.SectionAnime && section != aggregator.SectionOther
	if late {
		pending++
	}
	for _, err := range errs {
		switch {
		case err == nil:
		case quick && errors.Is(err, context.DeadlineExceeded):
			pending++ // it keeps loading: the next question finds it ready
		default:
			sure = false
		}
	}
	var lists [][]stremio.MetaPreview
	for i := range answers {
		if p.Kids {
			answers[i] = aggregator.KidsRows(answers[i], p.MaxAge)
		}
		var found []stremio.MetaPreview
		for _, row := range answers[i] {
			if row.Pending {
				pending++
			}
			found = append(found, row.Items...)
		}
		lists = append(lists, found)
	}
	vouched := slices.DeleteFunc(slices.Concat(slices.Concat(refs...), wished), func(x aggregator.Reference) bool {
		return p.Kids && !aggregator.KidsAllowed(x.Meta, p.MaxAge)
	})
	slices.Reverse(lists) // what answers the right name first
	merged := aggregator.RankSearch(queries, vouched, sure, append(lists, known)...)
	rows := answers[0]
	writeJSON(w, http.StatusOK, map[string]any{
		"query": query, "rows": s.names.rows(aggregator.SlimRows(rows)), "merged": s.names.items(stremio.Previews(merged)), "corrected": corrected, "pending": pending,
		"understood": answer.Understood, "late": late && phrased, "people": append([]tmdb.FoundPerson{}, answer.People...),
	})
}

// ofType limits a wish to the type or section being searched.
func ofType(w phrase.Wish, typ, section string) phrase.Wish {
	for _, k := range []string{typ, section} {
		if k == phrase.Movie || k == phrase.Series {
			w.Kind = k
		}
	}
	return w
}

const (
	// suggestMax: titles answered from memory while the person types.
	suggestMax = 40
	// phrasesMax: ways of finishing a phrase offered with them ("filmes de te" → "Filmes de terror").
	phrasesMax = 4
)

// handleSearchSuggest answers each letter typed with the titles the server has
// already seen in the person's catalogs: no add-on is asked, so it is instant.
func (s *Server) handleSearchSuggest(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if query == "" || len(query) > 200 {
		badRequest(w, r, "q must have between 1 and 200 characters")
		return
	}
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	p := principal(r)
	items, corrected := s.Agg.Suggest(list, query, r.URL.Query().Get("type"), sectionParam(r), queryInt(r, "limit", suggestMax, 1, 100), kidsFilter(p))
	phrases := []string{}
	if s.TMDB.Enabled() && !p.Kids { // it is TMDB that answers them, and they offer "Filmes de terror" too
		phrases = append(phrases, phrase.Suggest(query, time.Now(), phrasesMax)...)
	}
	writeJSON(w, http.StatusOK, map[string]any{"query": query, "items": s.names.items(items), "corrected": corrected, "phrases": phrases})
}

// handleSearchIdeas says what can be asked for before anything is typed
// ("Comédias dos anos 90"). Without TMDB there is nobody to answer them.
func (s *Server) handleSearchIdeas(w http.ResponseWriter, r *http.Request) {
	ideas := []string{}
	if s.TMDB.Enabled() {
		ideas = phrase.Ideas(time.Now(), principal(r).Kids)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ideas": ideas})
}

// kidsFilter keeps what the profile may see (nil: everything).
func kidsFilter(p *auth.Principal) func(stremio.MetaPreview) bool {
	if !p.Kids {
		return nil
	}
	return func(m stremio.MetaPreview) bool { return aggregator.KidsAllowed(m, p.MaxAge) }
}

// searchReferences asks TMDB what the search is about, in Portuguese and in
// English, and teaches the search as you type the names it finds.
func (s *Server) searchReferences(ctx context.Context, term, typ, section string) ([]aggregator.Reference, error) {
	names, people, err := s.TMDB.Search(ctx, term)
	if err != nil {
		return nil, err
	}
	var out []aggregator.Reference
	for i, l := range [][]tmdb.SearchItem{names, people} {
		for _, x := range l {
			s.Agg.LearnNames(x.Type, x.ID, x.Names)
			for _, m := range searchPreviews([]tmdb.SearchItem{x}, typ, section) {
				out = append(out, aggregator.Reference{Meta: m, Names: x.Names, TMDBID: x.TMDBID, Person: i == 1})
			}
		}
	}
	return out, nil
}

// searchPreviews turns titles found by TMDB into list items.
func searchPreviews(list []tmdb.SearchItem, typ, section string) []stremio.MetaPreview {
	out := make([]stremio.MetaPreview, 0, len(list))
	for _, x := range list {
		if (typ != "" && x.Type != typ) || ((section == aggregator.SectionMovies || section == aggregator.SectionSeries) && x.Type != section) ||
			section == aggregator.SectionAnime || section == aggregator.SectionOther {
			continue
		}
		m := stremio.MetaPreview{ID: x.ID, Type: x.Type, Name: x.Name, Poster: x.Poster, Background: x.Background, Description: x.Description, ReleaseInfo: stremio.FlexString(x.ReleaseInfo), Genres: x.Genres}
		if x.Rating > 0 {
			m.IMDBRating = stremio.Rating(strconv.FormatFloat(x.Rating, 'f', 1, 64))
		}
		out = append(out, m)
	}
	return out
}

// handleAddSearchHistory records a search term without searching again (the
// live search panel saves the term the user settled on).
func (s *Server) handleAddSearchHistory(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Q string `json:"q"`
	}
	if err := readJSON(r, &body); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	q := strings.TrimSpace(body.Q)
	if q == "" || len(q) > 200 {
		badRequest(w, r, "q must have between 1 and 200 characters")
		return
	}
	if err := s.Store.AddSearch(r.Context(), owner(r), q); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleSearchHistory(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListSearches(r.Context(), owner(r), queryInt(r, "limit", 20, 1, 50))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"history": items})
}

func (s *Server) handleClearSearchHistory(w http.ResponseWriter, r *http.Request) {
	// ?q=: tira só esse termo; sem ele, limpa tudo.
	if q := strings.TrimSpace(r.URL.Query().Get("q")); q != "" {
		if err := s.Store.DeleteSearch(r.Context(), owner(r), q); err != nil {
			s.fail(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err := s.Store.ClearSearches(r.Context(), owner(r)); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleMeta(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	typ, id := r.PathValue("type"), r.PathValue("id")
	// TMDB (pt-BR synopsis, cast, logo...) in parallel with the add-ons; it
	// never delays the answer by more than a short budget.
	details := make(chan *tmdb.Details, 1)
	go func() { details <- s.tmdbDetails(r.Context(), typ, id, 2500*time.Millisecond) }()
	res, err := s.Agg.Meta(r.Context(), list, typ, id)
	if err != nil {
		if res != nil && len(res.Attempts) > 0 {
			writeJSON(w, http.StatusNotFound, map[string]any{
				"error":    map[string]string{"code": "meta_not_found", "message": err.Error()},
				"attempts": res.Attempts, "requestId": reqID(r),
			})
			return
		}
		s.fail(w, r, err)
		return
	}
	var item *store.LibraryItem
	if it, err := s.Library.Get(r.Context(), owner(r), id); err == nil {
		item = it
	} else if !errors.Is(err, store.ErrNotFound) {
		s.fail(w, r, err)
		return
	}
	addon, attempts := any(res.Addon), any(res.Attempts)
	if !seesSources(r) {
		addon, attempts = nil, nil // clients never see which add-on answered
	}
	info := <-details
	if info != nil && info.Title != "" && s.names.set(typ, id, info.Title) {
		go s.names.save(typ, id) // the page does not wait for the disk
	}
	meta := res.Meta
	if meta != nil {
		m := *meta // the cached one keeps the name of the add-on
		m.Name = s.names.of(typ, id, m.Name)
		meta = &m
	}
	if item != nil {
		item.Name = s.names.of(item.Type, item.ID, item.Name)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"meta": meta, "addon": addon, "attempts": attempts, "libraryItem": item, "details": info,
	})
}

// tmdbDetails returns the TMDB details of a movie/series, or nil (disabled,
// unknown title, or slower than budget: the next request gets it from memory).
func (s *Server) tmdbDetails(ctx context.Context, typ, id string, budget time.Duration) *tmdb.Details {
	if !s.TMDB.Enabled() || (typ != "movie" && typ != "series") {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	d, err := s.TMDB.Details(ctx, typ, id)
	if err != nil {
		return nil
	}
	return d
}

// handleDetails returns what TMDB knows about a movie or series in Portuguese.
func (s *Server) handleDetails(w http.ResponseWriter, r *http.Request) {
	if !s.TMDB.Enabled() {
		writeError(w, r, http.StatusServiceUnavailable, "tmdb_disabled", "TMDB is not configured (VISION_TMDB_KEY)")
		return
	}
	d, err := s.TMDB.Details(r.Context(), r.PathValue("type"), r.PathValue("id"))
	if err != nil {
		s.tmdbFail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"details": d})
}

// handleTrending returns the week's trending titles (TMDB, pt-BR): the
// backdrop of the profile picker.
func (s *Server) handleTrending(w http.ResponseWriter, r *http.Request) {
	if !s.TMDB.Enabled() {
		writeError(w, r, http.StatusServiceUnavailable, "tmdb_disabled", "TMDB is not configured (VISION_TMDB_KEY)")
		return
	}
	items, err := s.TMDB.Trending(r.Context())
	if err != nil {
		s.tmdbFail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

// handleSeasonDetails returns the Portuguese names, synopses and images of
// the episodes of a season.
func (s *Server) handleSeasonDetails(w http.ResponseWriter, r *http.Request) {
	if !s.TMDB.Enabled() {
		writeError(w, r, http.StatusServiceUnavailable, "tmdb_disabled", "TMDB is not configured (VISION_TMDB_KEY)")
		return
	}
	season, err := strconv.Atoi(r.PathValue("season"))
	if err != nil || season < 0 {
		badRequest(w, r, "season must be a number")
		return
	}
	eps, err := s.TMDB.Season(r.Context(), r.PathValue("type"), r.PathValue("id"), season)
	if err != nil {
		s.tmdbFail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"season": season, "episodes": eps})
}

func (s *Server) tmdbFail(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, tmdb.ErrNotFound) {
		writeError(w, r, http.StatusNotFound, "not_found", "title not found on TMDB")
		return
	}
	writeError(w, r, http.StatusBadGateway, "tmdb_unavailable", "TMDB did not answer")
}

// StreamItem is a stream with its origin and playback description.
type StreamItem struct {
	Addon     aggregator.AddonRef `json:"addon"`
	Stream    stremio.Stream      `json:"stream"`
	Playback  streaming.Playback  `json:"playback"`
	Info      streaming.Info      `json:"info"`
	P2P       bool                `json:"p2p"`
	Playable  bool                `json:"playable"` // can start in the web player
	Score     float64             `json:"score"`    // automatic choice: add-on ranking + quality + how easily it plays
	Subtitles []SubtitleItem      `json:"subtitles,omitempty"`
	// Fallback: the same channel/station found in another add-on (used when
	// the original sources stop working).
	Fallback *FallbackOf `json:"fallback,omitempty"`
	// Audio: "dublado" (Portuguese audio) or "legendado" (original audio,
	// Portuguese subtitles); empty for live channels.
	Audio string `json:"audio,omitempty"`
	// Lang: the audio language a viewer picks ("pt-BR", "original", "es"...);
	// empty for live channels.
	Lang string `json:"lang,omitempty"`
	// Langs: every audio language the release names (a multi-audio one has
	// several): the player picks the file's track in the language asked for.
	Langs []string `json:"langs,omitempty"`
	// Label: what the viewer sees for this source ("Full HD · Dublado").
	Label string `json:"label"`
	// Ref: the original stream, sealed (clients only, who get a clean stream):
	// the player sends it back so the automatic Telegram archive still works.
	Ref   string `json:"ref,omitempty"`
	order int
}

// FallbackOf is the item of another add-on a fallback stream belongs to.
type FallbackOf struct {
	Type  string  `json:"type"`
	ID    string  `json:"id"`
	Name  string  `json:"name"`
	Score float64 `json:"score"`
}

// SubtitleItem is a subtitle with a signed, browser-ready WebVTT URL.
type SubtitleItem struct {
	ID     string               `json:"id,omitempty"`
	URL    string               `json:"url"`
	VTTURL string               `json:"vttUrl"`
	Lang   string               `json:"lang"`
	Label  string               `json:"label,omitempty"`
	Addon  *aggregator.AddonRef `json:"addon,omitempty"`
}

func (s *Server) subtitleItem(sub stremio.Subtitle, addon *aggregator.AddonRef, offsetMs int) SubtitleItem {
	q := url.Values{"from": {sub.URL}}
	if offsetMs != 0 {
		q.Set("offset", strconv.Itoa(offsetMs))
	}
	return SubtitleItem{ID: sub.ID, URL: sub.URL, VTTURL: s.Signer.Sign("/api/stream/subtitles.vtt", q), Lang: sub.Lang, Label: sub.Label, Addon: addon}
}

func (s *Server) handleStreams(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	settings, err := s.Library.GetSettings(r.Context(), owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	q := r.URL.Query()
	typ, id := r.PathValue("type"), r.PathValue("id")
	sortBy := q.Get("sort")
	if sortBy == "" {
		sortBy = settings.StreamSort
	}
	hideP2P := settings.HideP2P
	if v := q.Get("hideP2P"); v != "" {
		hideP2P = queryBool(r, "hideP2P")
	}
	quality := q.Get("quality") // exact resolution filter: 4K, 1080p, 720p, 480p
	live := isLiveType(typ)
	wantAudio, wantLang := "", ""
	if !live {
		wantAudio = preferredAudio(r, settings.AudioLanguage)
		wantLang = preferredLang(r, settings.AudioLanguage)
	}
	// Live channels: the same channel in other add-ons (fallback sources after
	// the original ones; ?name= is the channel name). The search runs while the
	// original add-on answers, and never holds the channel back for long.
	var fallbacks <-chan []channelFallback
	if name := strings.TrimSpace(q.Get("name")); name != "" && len(name) <= 120 {
		section := sectionParam(r)
		if !aggregator.IsLiveSection(section) {
			section = aggregator.SectionTV
		}
		fallbacks = s.findChannelFallbacks(r.Context(), owner(r), list, section, id, name)
	}
	sctx := r.Context()
	if fallbacks != nil {
		// Some channel add-ons take 8 s to list their sources: with the same
		// channel already found elsewhere, the viewer does not wait for them.
		var stop context.CancelFunc
		sctx, stop = context.WithCancel(sctx)
		defer stop()
		fallbacks = stopWhenFound(sctx, fallbacks, liveSourceWait, stop)
	}
	results, err := s.Agg.Streams(sctx, list, typ, id)
	if err != nil && !errors.Is(err, aggregator.ErrNoAddon) {
		s.fail(w, r, err)
		return
	}
	opts := streaming.DescribeOptions{VideoID: id, TorrentEnabled: s.Torrents != nil, TranscodeEnabled: s.Transcoder != nil}
	type addonSummary struct {
		Addon      aggregator.AddonRef `json:"addon"`
		Count      int                 `json:"count"`
		Error      string              `json:"error,omitempty"`
		DurationMs int64               `json:"durationMs"`
		System     bool                `json:"system"`
		Score      float64             `json:"score"`
		Rank       int                 `json:"rank"`
		Best       bool                `json:"best"`
		Skipped    bool                `json:"skipped,omitempty"`
		Pending    bool                `json:"pending,omitempty"`
	}
	kind := routing.Kind(typ)
	leader := s.Router.Leader(kind)
	pref := preferredResolution(settings.PreferredQuality)
	year := 0
	if typ == "movie" {
		if y := queryInt(r, "year", 0, 0, 3000); y >= 1880 && y <= 2100 {
			year = y
		}
	}
	summaries := make([]addonSummary, 0, len(results))
	items := []StreamItem{}
	total, order := 0, 0
	for _, res := range results {
		summaries = append(summaries, addonSummary{
			Addon: res.Addon, Count: len(res.Streams), Error: res.Error, DurationMs: res.DurationMs, System: res.System,
			Score: res.Score, Rank: res.Rank, Best: leader != "" && res.Addon.Key == leader, Skipped: res.Skipped, Pending: res.Pending,
		})
		for _, st := range res.Streams {
			total++
			order++
			pb := s.Signer.Describe(st, opts)
			info := streaming.ParseInfo(st)
			it := StreamItem{Addon: res.Addon, Stream: st, Playback: pb, Info: info, P2P: pb.Kind == streaming.KindTorrent, Playable: playable(pb), order: order}
			it.Score = autoScore(it, res.Score, pref)
			if year > 0 && wrongYear(it, year) {
				it.Score = math.Round((it.Score-25)*10) / 10 // probably another film (a sequel in a pack)
			}
			if hideP2P && it.P2P {
				continue
			}
			if quality != "" && !strings.EqualFold(info.Quality, quality) {
				continue
			}
			addon := res.Addon
			for _, sub := range st.Subtitles {
				if sub.URL != "" {
					it.Subtitles = append(it.Subtitles, s.subtitleItem(sub, &addon, settings.SubtitleOffsetMs))
				}
			}
			items = append(items, it)
		}
	}
	sortStreams(items, sortBy, settings.PreferredQuality)
	// The copies in Vision's Telegram archive come first (they start at once).
	items = append(s.telegramStreams(r, typ, id, opts), items...)
	nFallbacks := 0
	if fallbacks != nil {
		// With an original source that plays, the fallbacks get a short wait
		// (the search keeps going and is cached for the next time).
		wait := fallbackWaitNoSource
		if slices.ContainsFunc(items, func(it StreamItem) bool { return it.Playable || it.Playback.Kind == streaming.KindYouTube }) {
			wait = fallbackWaitWithSource
		}
		var found []channelFallback
		select {
		case found = <-fallbacks:
		case <-time.After(wait):
		case <-r.Context().Done():
		}
		for _, fb := range s.describeFallbacks(found, opts) {
			if hideP2P && fb.P2P {
				continue
			}
			order++
			fb.order = order
			items = append(items, fb)
			nFallbacks++
		}
	}
	for i := range items {
		if k := items[i].Playback.Kind; items[i].Audio == "" && !live && k != streaming.KindYouTube && k != streaming.KindExternal {
			items[i].Audio = audioOf(items[i].Info, items[i].Addon.ID)
		}
		if items[i].Audio != "" && items[i].Lang == "" { // the archive knows its own
			items[i].Lang = langOf(items[i])
			items[i].Langs = audioLangs(items[i])
		}
		items[i].Label = streamLabel(items[i], live)
	}
	// The automatic choice: the best-scored stream that plays in the browser,
	// in the audio version the viewer prefers (dubbed or subtitled) when
	// there is one.
	var recommended *StreamItem
	alternatives := []int{}
	best := -1
	for i := range items {
		if !items[i].Playable {
			continue
		}
		if best < 0 || items[i].Score > items[best].Score {
			best = i
		}
	}
	if wantAudio != "" {
		if b := bestOf(items, wantAudio); b >= 0 {
			best = b
		}
	}
	if wantLang != "" {
		// Another language (Spanish, English...): its best source, else the
		// original audio.
		if b := bestOfLang(items, wantLang); b >= 0 {
			best = b
		} else if b := bestOf(items, audioSubbed); b >= 0 {
			best = b
		}
	}
	if best >= 0 {
		ranked := make([]int, 0, len(items))
		for i := range items {
			if i != best && items[i].Playable {
				ranked = append(ranked, i)
			}
		}
		// Fallbacks keep the same audio first: a dubbed film should not
		// switch to the original audio just because one source failed.
		same, sameLang := items[best].Audio, items[best].Lang
		if wantLang != "" && hasLang(items[best], wantLang) {
			sameLang = wantLang
		}
		sort.SliceStable(ranked, func(a, b int) bool {
			sa, sb := items[ranked[a]].Audio == same, items[ranked[b]].Audio == same
			if sa && sb {
				sa, sb = hasLang(items[ranked[a]], sameLang), hasLang(items[ranked[b]], sameLang)
			}
			if sa != sb {
				return sa
			}
			return items[ranked[a]].Score > items[ranked[b]].Score
		})
		alternatives = ranked[:min(len(ranked), 8)]
		s.prewarm(items[best], id)
	}
	dubbed, subbed := -1, -1
	// The best source of each audio language, for the language picker.
	langs, langIdx := []string{}, []int{}
	if !live {
		dubbed, subbed = bestOf(items, audioDubbed), bestOf(items, audioSubbed)
		add := func(l string) {
			if l != "" && !slices.Contains(langs, l) {
				if b := bestOfLang(items, l); b >= 0 {
					langs, langIdx = append(langs, l), append(langIdx, b)
				}
			}
		}
		for i := range items {
			add(items[i].Lang)
		}
		// Languages only a multi-audio release carries (the player switches
		// to that track of the file).
		for i := range items {
			if items[i].Playable && len(items[i].Langs) > 1 {
				for _, l := range items[i].Langs {
					if knownLang(l) {
						add(l)
					}
				}
			}
		}
	}
	// ?limit=: only the first N sources go back (plus the recommended one,
	// its alternatives and the best of each audio version). A popular film
	// has 1,800+ torrents, ~5 MB of JSON that the phone would download just
	// to show the first few.
	count := len(items)
	if limit := queryInt(r, "limit", 0, 0, 1000); limit > 0 && len(items) > limit {
		extra := append(append(append([]int{}, alternatives...), langIdx...), dubbed, subbed)
		items, best, extra = trimStreams(items, limit, best, extra)
		n := len(alternatives)
		alternatives, langIdx = extra[:n], extra[n:n+len(langIdx)]
		dubbed, subbed = extra[len(extra)-2], extra[len(extra)-1]
	}
	sources := seesSources(r)
	if !sources {
		for i := range items {
			items[i] = s.clientItem(items[i])
		}
		summaries = []addonSummary{}
	}
	if best >= 0 {
		recommended = &items[best]
	}
	var leaderRef *routing.Ref
	for _, res := range results {
		if sources && res.Addon.Key == leader {
			leaderRef = &routing.Ref{Key: res.Addon.Key, Name: res.Addon.Name, Logo: res.Addon.Logo}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"type": typ, "id": id, "sort": sortBy, "hideP2P": hideP2P,
		"addons": summaries, "total": total, "count": count, "shown": len(items), "streams": items,
		"recommended": recommended, "recommendedIndex": best, "alternatives": alternatives,
		"routing": map[string]any{"kind": kind, "best": leaderRef},
		"noAddon": errors.Is(err, aggregator.ErrNoAddon), "fallbacks": nFallbacks,
		"audio":     map[string]any{"dublado": dubbed, "legendado": subbed, "preferred": wantAudio},
		"languages": languageList(items, langs, langIdx, wantLang),
		"sources":   sources,
	})
}

// streamLanguage is one audio language offered for a title: its best source.
type streamLanguage struct {
	Lang  string `json:"lang"`
	Index int    `json:"index"`
	Count int    `json:"count"`
}

// languageList orders the languages: Portuguese, the original audio, then
// the others by how many sources have them.
func languageList(items []StreamItem, langs []string, idx []int, preferred string) map[string]any {
	out := make([]streamLanguage, 0, len(langs))
	for i, l := range langs {
		// Portuguese of Portugal next to the Brazilian dub would read as the
		// same option twice ("Português"): the dub is the one offered.
		if idx[i] < 0 || (l == "pt" && slices.Contains(langs, "pt-BR")) {
			continue
		}
		c := 0
		for j := range items {
			if hasLang(items[j], l) {
				c++
			}
		}
		out = append(out, streamLanguage{Lang: l, Index: idx[i], Count: c})
	}
	rank := func(l streamLanguage) int {
		switch l.Lang {
		case "pt-BR":
			return 0
		case "original":
			return 1
		}
		return 2
	}
	sort.SliceStable(out, func(a, b int) bool {
		if ra, rb := rank(out[a]), rank(out[b]); ra != rb {
			return ra < rb
		}
		return out[a].Count > out[b].Count
	})
	return map[string]any{"list": out, "preferred": preferred}
}

// trimStreams keeps the first limit items and also the recommended one and
// its alternatives, in their order; best and alternatives are renumbered.
func trimStreams(items []StreamItem, limit, best int, alternatives []int) ([]StreamItem, int, []int) {
	keep := make([]bool, len(items))
	for i := 0; i < limit && i < len(items); i++ {
		keep[i] = true
	}
	if best >= 0 {
		keep[best] = true
	}
	for _, a := range alternatives {
		if a >= 0 {
			keep[a] = true
		}
	}
	pos := make([]int, len(items))
	out := make([]StreamItem, 0, limit+len(alternatives)+1)
	for i, k := range keep {
		pos[i] = -1
		if k {
			pos[i] = len(out)
			out = append(out, items[i])
		}
	}
	alts := make([]int, len(alternatives))
	for i, a := range alternatives {
		alts[i] = -1
		if a >= 0 {
			alts[i] = pos[a]
		}
	}
	if best >= 0 {
		best = pos[best]
	}
	return out, best, alts
}

// playable tells whether the web player can start the stream.
func playable(pb streaming.Playback) bool {
	switch pb.Kind {
	case streaming.KindHTTP, streaming.KindHLS:
		return pb.URL != ""
	case streaming.KindTorrent:
		return pb.URL != ""
	}
	return false
}

func qualityValue(res int) float64 {
	switch qualityRank(res) {
	case 2160:
		return 1
	case 1080:
		return 0.9
	case 720:
		return 0.7
	case 480:
		return 0.4
	}
	return 0.5 // unknown (live channels rarely say)
}

// autoScore rates a stream for the automatic choice (0..100): 30% the
// add-on's ranking for this kind, 30% how close the quality is to the
// preference and 40% how likely the stream starts quickly in the browser.
// The last part matters most: a 4K HEVC REMUX of 60 GB with lossless audio
// "wins" on paper and never starts on a phone, while a 2 GB H.264 MP4 with
// hundreds of seeders plays in seconds anywhere.
func autoScore(it StreamItem, addonScore float64, pref int) float64 {
	r := qualityRank(it.Info.Resolution)
	q := qualityValue(it.Info.Resolution)
	if pref > 0 && r > 0 {
		if r <= pref {
			q = qualityValue(r) / qualityValue(pref)
		} else {
			q = 0.85 // above the preference: good, but heavier
		}
	} else if pref == 0 && r >= 2160 {
		q = 0.9 // no preference: 1080p is the sweet spot for streaming
	} else if pref == 0 && r == 1080 {
		q = 1
	}
	var play float64
	switch it.Playback.Kind {
	case streaming.KindHTTP, streaming.KindHLS:
		play = 0.6 + 0.4*streamCompat(it)
		if it.Playback.Kind == streaming.KindHLS {
			play = 0.9
		}
	case streaming.KindTorrent:
		if it.Playback.URL != "" {
			seeds := 0.3 // unknown: many add-ons do not say
			if it.Info.Seeders > 0 {
				seeds = math.Log1p(math.Min(float64(it.Info.Seeders), 300)) / math.Log1p(300)
			}
			play = 0.2 + 0.45*seeds + 0.35*streamCompat(it)
		}
	case streaming.KindYouTube:
		play = 0.5
	case streaming.KindExternal:
		play = 0.1
	}
	if it.Info.Cached {
		play = math.Max(play, 0.85+0.15*streamCompat(it))
	}
	return math.Round((0.30*addonScore+30*q+40*play)*10) / 10
}

var reYear = regexp.MustCompile(`(?:^|[^0-9])((?:19|20)[0-9]{2})(?:[^0-9p]|$)`)

// wrongYear tells whether a movie stream names years and none is the film's
// (±1: release dates differ between countries). Packs list several files and
// some add-ons pick the wrong one, such as the sequel.
func wrongYear(it StreamItem, year int) bool {
	text := it.Info.Filename
	if text == "" {
		text = firstLineOf(it.Stream.Title + "\n" + it.Stream.Description)
	}
	found := false
	for _, m := range reYear.FindAllStringSubmatch(text, -1) {
		y, _ := strconv.Atoi(m[1])
		if y >= year-1 && y <= year+1 {
			return false
		}
		found = true
	}
	return found
}

func firstLineOf(s string) string {
	for _, l := range strings.Split(s, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			return l
		}
	}
	return ""
}

var (
	reTenBit = regexp.MustCompile(`(?i)\b(10[ .-]?bits?|hi10p?)\b`)
	reRemux  = regexp.MustCompile(`(?i)\b(remux|bdremux|bluray[ .-]?remux|bd25|bd50|iso)\b`)
)

// streamCompat (0..1) estimates how well a stream plays in a browser without
// converting the video, and how light it is to fetch.
func streamCompat(it StreamItem) float64 {
	c := 0.55 // codec unknown
	switch it.Info.Codec {
	case "H.264":
		c = 0.85
	case "VP9":
		c = 0.6
	case "HEVC":
		c = 0.35 // Safari and some Chromium only; others need the server to convert
	case "AV1":
		c = 0.3
	case "XviD":
		c = 0.1
	}
	if it.Playback.WebReady && (it.Info.Codec == "" || it.Info.Codec == "H.264") {
		c = 1 // MP4 with H.264: plays straight, no ffmpeg
	} else if it.Playback.WebReady {
		c += 0.1
	}
	text := it.Stream.Name + " " + it.Stream.Title + " " + it.Stream.Description + " " + it.Info.Filename
	if reTenBit.MatchString(text) {
		c -= 0.1
	}
	for _, h := range it.Info.HDR {
		if h == "DV" || h == "DOVI" || strings.HasPrefix(h, "DOLBY") {
			c -= 0.15 // Dolby Vision: purple/green picture outside a few devices
			break
		}
	}
	if len(it.Info.HDR) > 0 {
		c -= 0.05
	}
	for _, a := range it.Info.Audio {
		if a == "TRUEHD" || a == "ATMOS" || strings.HasPrefix(a, "DTS") {
			c -= 0.05 // the server converts it, but it means a heavy file
			break
		}
	}
	if it.Playback.WebReady {
		for _, a := range it.Info.Audio {
			if a == "AC3" || a == "EAC3" || a == "E-AC-3" || strings.HasPrefix(a, "DD") || strings.HasPrefix(a, "DTS") || a == "TRUEHD" {
				c -= 0.2 // an MP4 that plays straight, but silent in Chrome and Firefox
				break
			}
		}
	}
	if reRemux.MatchString(text) {
		c -= 0.1
	}
	switch gb := float64(it.Info.Size) / 1e9; {
	case gb > 30:
		c -= 0.45
	case gb > 15:
		c -= 0.3
	case gb > 8:
		c -= 0.15
	}
	return math.Max(0, math.Min(1, c))
}

func qualityRank(res int) int {
	switch {
	case res >= 2160:
		return 2160
	case res >= 1080:
		return 1080
	case res >= 720:
		return 720
	case res > 0:
		return 480
	}
	return 0
}

func preferredResolution(q string) int {
	switch strings.ToLower(q) {
	case "4k":
		return 2160
	case "1080p":
		return 1080
	case "720p":
		return 720
	case "480p":
		return 480
	}
	return 0 // any
}

// sortStreams orders streams. "auto" (default) uses the automatic score;
// "addon" keeps the add-on ranking order; "quality" puts the preferred resolution first, then lower ones,
// then higher ones; cached debrid links and seeders break ties.
func sortStreams(items []StreamItem, by, preferred string) {
	pref := preferredResolution(preferred)
	qualityKey := func(it StreamItem) int {
		r := qualityRank(it.Info.Resolution)
		if pref == 0 || r <= pref {
			return r + 10000 // within budget: higher is better
		}
		return 10000 - r // above the preferred resolution goes last
	}
	less := func(a, b StreamItem) bool {
		switch by {
		case "auto", "":
			if a.Playable != b.Playable {
				return a.Playable
			}
			if a.Score != b.Score {
				return a.Score > b.Score
			}
		case "quality":
			if ka, kb := qualityKey(a), qualityKey(b); ka != kb {
				return ka > kb
			}
			if a.Info.Cached != b.Info.Cached {
				return a.Info.Cached
			}
			if a.Info.Seeders != b.Info.Seeders {
				return a.Info.Seeders > b.Info.Seeders
			}
		case "seeders":
			if a.Info.Seeders != b.Info.Seeders {
				return a.Info.Seeders > b.Info.Seeders
			}
		case "size":
			if a.Info.Size != b.Info.Size {
				return a.Info.Size > b.Info.Size
			}
		}
		return a.order < b.order
	}
	sort.SliceStable(items, func(i, j int) bool { return less(items[i], items[j]) })
}

func (s *Server) handleSubtitles(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	settings, err := s.Library.GetSettings(r.Context(), owner(r))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	q := r.URL.Query()
	var extra []stremio.ExtraValue
	for _, name := range []string{"videoHash", "videoSize", "filename"} {
		if v := strings.TrimSpace(q.Get(name)); v != "" {
			extra = append(extra, stremio.ExtraValue{Name: name, Value: v})
		}
	}
	res := s.Agg.Subtitles(r.Context(), list, r.PathValue("type"), r.PathValue("id"), extra)
	langs := settings.SubtitleLanguages
	if l := q.Get("lang"); l != "" {
		langs = strings.Split(l, ",")
	}
	aggregator.SortSubtitles(res.Subtitles, langs)
	sources := seesSources(r)
	out := make([]SubtitleItem, 0, len(res.Subtitles))
	for _, sub := range res.Subtitles {
		addon := sub.Addon
		it := s.subtitleItem(sub.Subtitle, &addon, settings.SubtitleOffsetMs)
		if !sources {
			it.Addon, it.Label = nil, ""
		}
		out = append(out, it)
	}
	var attempts any = res.Attempts
	if !sources {
		attempts = nil
	}
	writeJSON(w, http.StatusOK, map[string]any{"subtitles": out, "attempts": attempts, "preferredLanguages": langs})
}

// metaInputFromPath fills type/id from the URL.
func metaInputFromPath(r *http.Request, m *library.MetaInput) {
	m.Type, m.ID = r.PathValue("type"), r.PathValue("id")
}

// handleStreamReport lets the player tell whether a stream really played: it
// is the strongest signal for the automatic ranking (only system add-ons are
// ranked; reports about personal add-ons are accepted and ignored).
func (s *Server) handleStreamReport(w http.ResponseWriter, r *http.Request) {
	var in struct {
		AddonKey string `json:"addonKey"`
		Type     string `json:"type"`
		OK       bool   `json:"ok"`
	}
	if err := readJSON(r, &in); err != nil || in.AddonKey == "" || in.Type == "" {
		badRequest(w, r, "addonKey and type are required")
		return
	}
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	if a, ok := s.addonKeyOf(list, in.AddonKey); ok && a.System {
		s.Router.Observe(routing.Ref{Key: a.Key, Name: a.Manifest.Name, Logo: a.Manifest.Logo}, in.Type,
			routing.Outcome{Source: routing.SourcePlayback, Played: in.OK})
	}
	w.WriteHeader(http.StatusNoContent)
}
