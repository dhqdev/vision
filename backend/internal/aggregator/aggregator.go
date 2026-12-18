// Package aggregator fans requests out to the user's add-ons and merges the
// results, following stremio-core's AggrRequest semantics:
//
//   - catalogs: every catalog of every add-on whose extras are satisfied
//   - meta: every add-on supporting the id; the first one (in collection order)
//     that answers wins
//   - streams / subtitles: every supporting add-on, all results kept
package aggregator

import (
	"context"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Aggregator performs aggregated add-on requests.
type Aggregator struct {
	client      *stremio.Client
	timeout     time.Duration
	concurrency int
	log         *slog.Logger
}

// New creates an aggregator.
func New(c *stremio.Client, timeout time.Duration, log *slog.Logger) *Aggregator {
	return &Aggregator{client: c, timeout: timeout, concurrency: 8, log: log}
}

// AddonRef identifies the add-on a result came from.
type AddonRef struct {
	Key  string `json:"key"`
	ID   string `json:"id"`
	Name string `json:"name"`
	Logo string `json:"logo,omitempty"`
}

func refOf(a addons.Installed) AddonRef {
	return AddonRef{Key: a.Key, ID: a.Manifest.ID, Name: a.Manifest.Name, Logo: a.Manifest.Logo}
}

// CatalogRow is one catalog page.
type CatalogRow struct {
	Addon      AddonRef              `json:"addon"`
	Type       string                `json:"type"`
	ID         string                `json:"id"`
	Name       string                `json:"name"`
	Items      []stremio.MetaPreview `json:"items"`
	HasMore    bool                  `json:"hasMore"`
	Error      string                `json:"error,omitempty"`
	DurationMs int64                 `json:"durationMs"`
}

// CatalogInfo describes an available catalog (for Discover filters).
type CatalogInfo struct {
	Addon          AddonRef            `json:"addon"`
	Type           string              `json:"type"`
	ID             string              `json:"id"`
	Name           string              `json:"name"`
	Extra          []stremio.ExtraProp `json:"extra"`
	Genres         []string            `json:"genres,omitempty"`
	SupportsSearch bool                `json:"supportsSearch"`
	SupportsSkip   bool                `json:"supportsSkip"`
	SupportsGenre  bool                `json:"supportsGenre"`
	BoardEligible  bool                `json:"boardEligible"`
}

// Catalogs lists every catalog of the given add-ons.
func Catalogs(list []addons.Installed, typ string) []CatalogInfo {
	out := []CatalogInfo{}
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if typ != "" && c.Type != typ {
				continue
			}
			info := CatalogInfo{Addon: refOf(a), Type: c.Type, ID: c.ID, Name: catalogName(a, c), Extra: c.Extra}
			if info.Extra == nil {
				info.Extra = []stremio.ExtraProp{}
			}
			info.SupportsSearch = c.ExtraNamesSupported("search")
			info.SupportsSkip = hasProp(c, "skip")
			if p, ok := c.ExtraProp("genre"); ok {
				info.SupportsGenre = true
				info.Genres = p.Options
			}
			info.BoardEligible = c.IsExtraSupported(nil)
			out = append(out, info)
		}
	}
	return out
}

// Types lists the distinct catalog types, in first-seen order.
func Types(list []addons.Installed) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if !seen[c.Type] {
				seen[c.Type] = true
				out = append(out, c.Type)
			}
		}
	}
	return out
}

func hasProp(c stremio.Catalog, name string) bool {
	_, ok := c.ExtraProp(name)
	return ok
}

func catalogName(a addons.Installed, c stremio.Catalog) string {
	if c.Name != "" {
		return c.Name
	}
	return a.Manifest.Name + " - " + c.Type
}

type catalogJob struct {
	addon   addons.Installed
	catalog stremio.Catalog
	extra   []stremio.ExtraValue
}

// Board returns the first page of every catalog that can be shown without
// extra arguments (Stremio's Board), optionally filtered by type.
func (g *Aggregator) Board(ctx context.Context, list []addons.Installed, typ string, limit int) []CatalogRow {
	var jobs []catalogJob
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ == "" || c.Type == typ) && c.IsExtraSupported(nil) {
				jobs = append(jobs, catalogJob{addon: a, catalog: c})
			}
		}
	}
	return g.runCatalogs(ctx, jobs, limit)
}

// Search queries every catalog supporting the "search" extra.
func (g *Aggregator) Search(ctx context.Context, list []addons.Installed, query, typ string, limit int) []CatalogRow {
	extra := []stremio.ExtraValue{{Name: "search", Value: query}}
	var jobs []catalogJob
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ == "" || c.Type == typ) && c.IsExtraSupported(extra) {
				jobs = append(jobs, catalogJob{addon: a, catalog: c, extra: extra})
			}
		}
	}
	return g.runCatalogs(ctx, jobs, limit)
}

// ErrUnsupported is returned when the add-on does not provide the resource.
var ErrUnsupported = errors.New("the add-on does not support this request")

// Catalog fetches one page of a single catalog.
func (g *Aggregator) Catalog(ctx context.Context, a addons.Installed, typ, id string, extra []stremio.ExtraValue) (CatalogRow, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceCatalog, Type: typ, ID: id, Extra: extra}
	if !a.Manifest.IsResourceSupported(p) {
		return CatalogRow{}, ErrUnsupported
	}
	var cat stremio.Catalog
	for _, c := range a.Manifest.Catalogs {
		if c.Type == typ && c.ID == id {
			cat = c
		}
	}
	rows := g.runCatalogs(ctx, []catalogJob{{addon: a, catalog: cat, extra: extra}}, 0)
	return rows[0], nil
}

func (g *Aggregator) runCatalogs(ctx context.Context, jobs []catalogJob, limit int) []CatalogRow {
	rows := make([]CatalogRow, len(jobs))
	sem := make(chan struct{}, g.concurrency)
	var wg sync.WaitGroup
	for i, j := range jobs {
		wg.Add(1)
		go func(i int, j catalogJob) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			start := time.Now()
			row := CatalogRow{Addon: refOf(j.addon), Type: j.catalog.Type, ID: j.catalog.ID, Name: catalogName(j.addon, j.catalog), Items: []stremio.MetaPreview{}}
			cctx, cancel := context.WithTimeout(ctx, g.timeout)
			defer cancel()
			var resp stremio.CatalogResponse
			err := g.client.Get(cctx, j.addon.TransportURL, stremio.ResourcePath{
				Resource: stremio.ResourceCatalog, Type: j.catalog.Type, ID: j.catalog.ID, Extra: j.extra}, &resp)
			row.DurationMs = time.Since(start).Milliseconds()
			if err != nil {
				row.Error = errText(err)
			} else {
				items := cleanMetas(resp.Metas, j.catalog.Type)
				row.HasMore = len(items) >= 100 && hasProp(j.catalog, "skip")
				if limit > 0 && len(items) > limit {
					items = items[:limit]
				}
				row.Items = items
			}
			rows[i] = row
		}(i, j)
	}
	wg.Wait()
	return rows
}

// cleanMetas drops invalid entries and duplicate ids.
func cleanMetas(in []stremio.MetaPreview, fallbackType string) []stremio.MetaPreview {
	out := make([]stremio.MetaPreview, 0, len(in))
	seen := map[string]bool{}
	for _, m := range in {
		if m.ID == "" || m.Name == "" || seen[m.ID] {
			continue
		}
		seen[m.ID] = true
		if m.Type == "" {
			m.Type = fallbackType
		}
		out = append(out, m)
	}
	return out
}

// MergeSearch flattens search rows into a single de-duplicated list, keeping
// the order of the first catalog that returned each item.
func MergeSearch(rows []CatalogRow) []stremio.MetaPreview {
	out := []stremio.MetaPreview{}
	seen := map[string]bool{}
	for _, r := range rows {
		for _, m := range r.Items {
			k := m.Type + "|" + m.ID
			if seen[k] {
				continue
			}
			seen[k] = true
			out = append(out, m)
		}
	}
	return out
}

// Attempt records the outcome of one add-on request.
type Attempt struct {
	Addon      AddonRef `json:"addon"`
	OK         bool     `json:"ok"`
	Error      string   `json:"error,omitempty"`
	DurationMs int64    `json:"durationMs"`
}

// MetaResult is the outcome of a meta request.
type MetaResult struct {
	Meta     *stremio.Meta `json:"meta"`
	Addon    *AddonRef     `json:"addon"`
	Attempts []Attempt     `json:"attempts"`
}

// ErrNoAddon means no installed add-on supports the request.
var ErrNoAddon = errors.New("no installed add-on supports this request")

// Meta requests every supporting add-on concurrently and returns the first
// successful answer in collection order.
func (g *Aggregator) Meta(ctx context.Context, list []addons.Installed, typ, id string) (*MetaResult, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceMeta, Type: typ, ID: id}
	var cands []addons.Installed
	for _, a := range list {
		if a.Manifest.IsResourceSupported(p) {
			cands = append(cands, a)
		}
	}
	if len(cands) == 0 {
		return &MetaResult{Attempts: []Attempt{}}, ErrNoAddon
	}
	type res struct {
		meta *stremio.Meta
		att  Attempt
	}
	results := make([]chan res, len(cands))
	cctx, cancel := context.WithTimeout(ctx, g.timeout)
	defer cancel()
	for i, a := range cands {
		results[i] = make(chan res, 1)
		go func(i int, a addons.Installed) {
			start := time.Now()
			var r stremio.MetaResponse
			err := g.client.Get(cctx, a.TransportURL, p, &r)
			at := Attempt{Addon: refOf(a), DurationMs: time.Since(start).Milliseconds()}
			switch {
			case err != nil:
				at.Error = errText(err)
			case r.Meta == nil || r.Meta.ID == "":
				at.Error = "empty meta"
			default:
				at.OK = true
			}
			results[i] <- res{meta: r.Meta, att: at}
		}(i, a)
	}
	out := &MetaResult{Attempts: []Attempt{}}
	for i := range cands {
		r := <-results[i]
		out.Attempts = append(out.Attempts, r.att)
		if r.att.OK {
			m := r.meta
			if m.Type == "" {
				m.Type = typ
			}
			ref := r.att.Addon
			out.Meta, out.Addon = m, &ref
			sortVideos(m)
			cancel() // stop the remaining (lower priority) requests
			return out, nil
		}
	}
	return out, errors.New("no add-on returned metadata for this item")
}

// sortVideos orders episodes by season/episode, leaving season 0 (specials) last.
func sortVideos(m *stremio.Meta) {
	if m == nil || len(m.Videos) < 2 || m.Type != "series" {
		return
	}
	sort.SliceStable(m.Videos, func(i, j int) bool {
		a, b := m.Videos[i], m.Videos[j]
		if (a.Season == 0) != (b.Season == 0) {
			return b.Season == 0
		}
		if a.Season != b.Season {
			return a.Season < b.Season
		}
		return a.Episode < b.Episode
	})
}

// AddonStreams is the stream list of one add-on.
type AddonStreams struct {
	Addon      AddonRef         `json:"addon"`
	Streams    []stremio.Stream `json:"streams"`
	Error      string           `json:"error,omitempty"`
	DurationMs int64            `json:"durationMs"`
}

// Streams requests every add-on providing streams for the video.
func (g *Aggregator) Streams(ctx context.Context, list []addons.Installed, typ, videoID string) ([]AddonStreams, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceStream, Type: typ, ID: videoID}
	var cands []addons.Installed
	for _, a := range list {
		if a.Manifest.IsResourceSupported(p) {
			cands = append(cands, a)
		}
	}
	if len(cands) == 0 {
		return []AddonStreams{}, ErrNoAddon
	}
	out := make([]AddonStreams, len(cands))
	var wg sync.WaitGroup
	for i, a := range cands {
		wg.Add(1)
		go func(i int, a addons.Installed) {
			defer wg.Done()
			start := time.Now()
			cctx, cancel := context.WithTimeout(ctx, g.timeout)
			defer cancel()
			var r stremio.StreamsResponse
			err := g.client.Get(cctx, a.TransportURL, p, &r)
			as := AddonStreams{Addon: refOf(a), Streams: []stremio.Stream{}, DurationMs: time.Since(start).Milliseconds()}
			if err != nil {
				as.Error = errText(err)
			} else {
				for _, s := range r.Streams {
					if s.URL != "" || s.InfoHash != "" || s.YtID != "" || s.ExternalURL != "" || s.NzbURL != "" {
						as.Streams = append(as.Streams, s)
					}
				}
			}
			out[i] = as
		}(i, a)
	}
	wg.Wait()
	return out, nil
}

// AddonSubtitle is a subtitle with its origin.
type AddonSubtitle struct {
	stremio.Subtitle
	Addon AddonRef `json:"addon"`
}

// SubtitlesResult aggregates subtitles.
type SubtitlesResult struct {
	Subtitles []AddonSubtitle `json:"subtitles"`
	Attempts  []Attempt       `json:"attempts"`
}

// Subtitles requests every subtitles add-on. extra may carry videoHash,
// videoSize and filename.
func (g *Aggregator) Subtitles(ctx context.Context, list []addons.Installed, typ, videoID string, extra []stremio.ExtraValue) SubtitlesResult {
	p := stremio.ResourcePath{Resource: stremio.ResourceSubtitles, Type: typ, ID: videoID, Extra: extra}
	check := stremio.ResourcePath{Resource: stremio.ResourceSubtitles, Type: typ, ID: videoID}
	var cands []addons.Installed
	for _, a := range list {
		if a.Manifest.IsResourceSupported(check) {
			cands = append(cands, a)
		}
	}
	type res struct {
		subs []AddonSubtitle
		att  Attempt
	}
	results := make([]res, len(cands))
	var wg sync.WaitGroup
	for i, a := range cands {
		wg.Add(1)
		go func(i int, a addons.Installed) {
			defer wg.Done()
			start := time.Now()
			cctx, cancel := context.WithTimeout(ctx, g.timeout)
			defer cancel()
			var r stremio.SubtitlesResponse
			err := g.client.Get(cctx, a.TransportURL, p, &r)
			at := Attempt{Addon: refOf(a), OK: err == nil, DurationMs: time.Since(start).Milliseconds()}
			var subs []AddonSubtitle
			if err != nil {
				at.Error = errText(err)
			} else {
				for _, s := range r.Subtitles {
					if s.URL != "" {
						subs = append(subs, AddonSubtitle{Subtitle: s, Addon: refOf(a)})
					}
				}
			}
			results[i] = res{subs: subs, att: at}
		}(i, a)
	}
	wg.Wait()
	out := SubtitlesResult{Subtitles: []AddonSubtitle{}, Attempts: []Attempt{}}
	for _, r := range results {
		out.Subtitles = append(out.Subtitles, r.subs...)
		out.Attempts = append(out.Attempts, r.att)
	}
	return out
}

// SortSubtitles puts preferred languages first (stable otherwise).
func SortSubtitles(subs []AddonSubtitle, preferred []string) {
	rank := func(lang string) int {
		l := strings.ToLower(lang)
		for i, p := range preferred {
			for _, alias := range LanguageAliases(p) {
				if l == alias {
					return i
				}
			}
		}
		return len(preferred)
	}
	sort.SliceStable(subs, func(i, j int) bool { return rank(subs[i].Lang) < rank(subs[j].Lang) })
}

// LanguageAliases maps a preference such as "pt-BR" to the codes add-ons use.
func LanguageAliases(pref string) []string {
	p := strings.ToLower(pref)
	switch p {
	case "pt-br", "pob", "pb":
		return []string{"pob", "pt-br", "pb", "pt_br", "brazilian", "portuguese (brazil)", "por", "pt", "portuguese"}
	case "pt", "por", "pt-pt":
		return []string{"por", "pt", "pt-pt", "portuguese", "pob", "pt-br"}
	case "en", "eng":
		return []string{"eng", "en", "english"}
	case "es", "spa":
		return []string{"spa", "es", "spanish", "spl", "es-419"}
	}
	return []string{p}
}

// Event sends a player/library event to every add-on that declares the
// resource (fire and forget, like Stremio). Errors are only logged.
func (g *Aggregator) Event(list []addons.Installed, resource, typ, id string, extra []stremio.ExtraValue) int {
	p := stremio.ResourcePath{Resource: resource, Type: typ, ID: id, Extra: extra}
	check := stremio.ResourcePath{Resource: resource, Type: typ, ID: id}
	sent := 0
	for _, a := range list {
		if !a.Manifest.IsResourceSupported(check) {
			continue
		}
		sent++
		go func(a addons.Installed) {
			ctx, cancel := context.WithTimeout(context.Background(), g.timeout)
			defer cancel()
			if err := g.client.Send(ctx, a.TransportURL, p); err != nil {
				g.log.Debug("add-on event failed", "addon", a.Manifest.ID, "resource", resource, "err", err)
			}
		}(a)
	}
	return sent
}

func errText(err error) string {
	switch {
	case errors.Is(err, stremio.ErrNotFound):
		return "not found"
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	}
	return err.Error()
}
