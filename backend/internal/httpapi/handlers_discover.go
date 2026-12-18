package httpapi

import (
	"errors"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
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

func (s *Server) handleCatalogs(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"catalogs": aggregator.Catalogs(list, r.URL.Query().Get("type"))})
}

func (s *Server) handleBoard(w http.ResponseWriter, r *http.Request) {
	list, ok := s.enabledAddons(w, r)
	if !ok {
		return
	}
	limit := queryInt(r, "limit", 20, 1, 100)
	rows := s.Agg.Board(r.Context(), list, r.URL.Query().Get("type"), limit)
	writeJSON(w, http.StatusOK, map[string]any{"rows": rows})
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
	writeJSON(w, http.StatusOK, map[string]any{"row": row, "catalog": cat, "extra": extra})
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
	limit := queryInt(r, "limit", 50, 1, 100)
	rows := s.Agg.Search(r.Context(), list, query, r.URL.Query().Get("type"), limit)
	_ = s.Store.AddSearch(r.Context(), principal(r).UserID, query)
	writeJSON(w, http.StatusOK, map[string]any{"query": query, "rows": rows, "merged": aggregator.MergeSearch(rows)})
}

func (s *Server) handleSearchHistory(w http.ResponseWriter, r *http.Request) {
	items, err := s.Store.ListSearches(r.Context(), principal(r).UserID, queryInt(r, "limit", 20, 1, 50))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"history": items})
}

func (s *Server) handleClearSearchHistory(w http.ResponseWriter, r *http.Request) {
	if err := s.Store.ClearSearches(r.Context(), principal(r).UserID); err != nil {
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
	if it, err := s.Library.Get(r.Context(), principal(r).UserID, id); err == nil {
		item = it
	} else if !errors.Is(err, store.ErrNotFound) {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"meta": res.Meta, "addon": res.Addon, "attempts": res.Attempts, "libraryItem": item,
	})
}

// StreamItem is a stream with its origin and playback description.
type StreamItem struct {
	Addon     aggregator.AddonRef `json:"addon"`
	Stream    stremio.Stream      `json:"stream"`
	Playback  streaming.Playback  `json:"playback"`
	Info      streaming.Info      `json:"info"`
	P2P       bool                `json:"p2p"`
	Subtitles []SubtitleItem      `json:"subtitles,omitempty"`
	order     int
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
	settings, err := s.Library.GetSettings(r.Context(), principal(r).UserID)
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
	results, err := s.Agg.Streams(r.Context(), list, typ, id)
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
	}
	summaries := make([]addonSummary, 0, len(results))
	items := []StreamItem{}
	total, order := 0, 0
	for _, res := range results {
		summaries = append(summaries, addonSummary{Addon: res.Addon, Count: len(res.Streams), Error: res.Error, DurationMs: res.DurationMs})
		for _, st := range res.Streams {
			total++
			order++
			pb := s.Signer.Describe(st, opts)
			info := streaming.ParseInfo(st)
			it := StreamItem{Addon: res.Addon, Stream: st, Playback: pb, Info: info, P2P: pb.Kind == streaming.KindTorrent, order: order}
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
	writeJSON(w, http.StatusOK, map[string]any{
		"type": typ, "id": id, "sort": sortBy, "hideP2P": hideP2P,
		"addons": summaries, "total": total, "count": len(items), "streams": items,
		"noAddon": errors.Is(err, aggregator.ErrNoAddon),
	})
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

// sortStreams orders streams. "addon" keeps the collection order (Stremio's
// behaviour); "quality" puts the preferred resolution first, then lower ones,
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
	settings, err := s.Library.GetSettings(r.Context(), principal(r).UserID)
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
	out := make([]SubtitleItem, 0, len(res.Subtitles))
	for _, sub := range res.Subtitles {
		addon := sub.Addon
		out = append(out, s.subtitleItem(sub.Subtitle, &addon, settings.SubtitleOffsetMs))
	}
	writeJSON(w, http.StatusOK, map[string]any{"subtitles": out, "attempts": res.Attempts, "preferredLanguages": langs})
}

// metaInputFromPath fills type/id from the URL.
func metaInputFromPath(r *http.Request, m *library.MetaInput) {
	m.Type, m.ID = r.PathValue("type"), r.PathValue("id")
}
