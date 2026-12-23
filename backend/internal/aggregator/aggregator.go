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
	"fmt"
	"log/slog"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Aggregator performs aggregated add-on requests.
type Aggregator struct {
	client   *stremio.Client
	timeout  time.Duration
	perAddon int // catalogs asked at once to the same add-on
	log      *slog.Logger

	// Router ranks the system add-ons per kind of content (nil: collection order).
	Router *routing.Tracker
	// BoardTimeout: the home screen and the section rows answer after this,
	// with the catalogs that are still loading marked Pending (they keep
	// loading in the background and come from the cache on the next request).
	// 0 waits for every catalog.
	BoardTimeout time.Duration
	// SoftTimeout: once it has passed and some add-on already returned
	// streams, answer without waiting for the slower ones (they finish in the
	// background, feeding the ranking and the cache). 0 waits for all.
	SoftTimeout time.Duration
	// CanPlay tells whether this server can play a stream (nil: any). Streams it
	// cannot play (web pages, usenet, torrents with the engine off) do not end the
	// wait: the add-on with the one that plays may be a second behind.
	CanPlay func(stremio.Stream) bool
	// WarmTimeout is how long WarmBoard waits for each catalog (nobody is
	// looking at the screen, so a slow add-on gets the time it needs).
	WarmTimeout time.Duration

	titles *titleIndex // every title seen, for the search as you type
}

// New creates an aggregator.
func New(c *stremio.Client, timeout time.Duration, log *slog.Logger) *Aggregator {
	return &Aggregator{client: c, timeout: timeout, perAddon: 8, log: log, titles: newTitleIndex()}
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
// Slim returns a copy of the row with the items as list previews.
func (r CatalogRow) Slim() CatalogRow {
	r.Items = stremio.Previews(r.Items)
	return r
}

// SlimRows applies Slim to every row (the cached rows are not touched).
func SlimRows(rows []CatalogRow) []CatalogRow {
	out := make([]CatalogRow, len(rows))
	for i, r := range rows {
		out[i] = r.Slim()
	}
	return out
}

type CatalogRow struct {
	Addon      AddonRef              `json:"addon"`
	Type       string                `json:"type"`
	ID         string                `json:"id"`
	Name       string                `json:"name"`
	Items      []stremio.MetaPreview `json:"items"`
	HasMore    bool                  `json:"hasMore"`
	NextSkip   int                   `json:"nextSkip,omitempty"` // skip of the next page
	Error      string                `json:"error,omitempty"`
	DurationMs int64                 `json:"durationMs"`
	Section    string                `json:"section"`
	// Pending: the add-on had not answered within the board deadline; the row
	// keeps loading in the background (ask again for it).
	Pending bool `json:"pending,omitempty"`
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
	Section        string              `json:"section"`
}

// Catalogs lists every catalog of the given add-ons (optionally of one type
// and/or one section).
func Catalogs(list []addons.Installed, typ, section string) []CatalogInfo {
	out := []CatalogInfo{}
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ != "" && c.Type != typ) || !inSection(a, c, section) {
				continue
			}
			info := CatalogInfo{Addon: refOf(a), Type: c.Type, ID: c.ID, Name: catalogName(a, c), Extra: c.Extra, Section: SectionOf(a, c)}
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
// extra arguments (Stremio's Board), optionally filtered by type and section.
func (g *Aggregator) Board(ctx context.Context, list []addons.Installed, typ, section string, limit int) []CatalogRow {
	return g.runCatalogs(ctx, boardJobs(list, typ, section), limit, g.BoardTimeout, 0)
}

// QuickBoard is the Board of the screens that ask again for the Pending rows:
// it does not wait for the deadline once there are enough to fill the screen.
func (g *Aggregator) QuickBoard(ctx context.Context, list []addons.Installed, typ, section string, limit int) []CatalogRow {
	return g.runCatalogs(ctx, boardJobs(list, typ, section), limit, g.BoardTimeout, g.BoardTimeout/3)
}

func boardJobs(list []addons.Installed, typ, section string) []catalogJob {
	var jobs []catalogJob
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ == "" || c.Type == typ) && inSection(a, c, section) && c.IsExtraSupported(nil) {
				jobs = append(jobs, catalogJob{addon: a, catalog: c})
			}
		}
	}
	return jobs
}

// WarmBoard loads every board catalog into the cache (no deadline, nothing
// returned): the background job that keeps the screens instant.
func (g *Aggregator) WarmBoard(ctx context.Context, list []addons.Installed) int {
	var jobs []catalogJob
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if c.IsExtraSupported(nil) {
				jobs = append(jobs, catalogJob{addon: a, catalog: c})
			}
		}
	}
	g.loadCatalogs(ctx, jobs, 1, 0, 0, max(g.timeout, g.WarmTimeout), warmPerAddon, enoughRows)
	return len(jobs)
}

func searchJobs(list []addons.Installed, query, typ, section string) []catalogJob {
	extra := []stremio.ExtraValue{{Name: "search", Value: query}}
	var jobs []catalogJob
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ == "" || c.Type == typ) && inSection(a, c, section) && c.IsExtraSupported(extra) {
				jobs = append(jobs, catalogJob{addon: a, catalog: c, extra: extra})
			}
		}
	}
	return jobs
}

// Search queries every catalog supporting the "search" extra.
func (g *Aggregator) Search(ctx context.Context, list []addons.Installed, query, typ, section string, limit int) []CatalogRow {
	return g.runCatalogs(ctx, searchJobs(list, query, typ, section), limit, 2*g.BoardTimeout, 0)
}

// QuickSearch is the Search of the screens that ask again for the Pending rows:
// it answers with what is in soon after something is found.
func (g *Aggregator) QuickSearch(ctx context.Context, list []addons.Installed, query, typ, section string, limit int) []CatalogRow {
	return g.loadCatalogs(ctx, searchJobs(list, query, typ, section), limit, g.BoardTimeout/2, g.BoardTimeout/6, g.timeout, g.perAddon, 1)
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
	rows := g.runCatalogs(ctx, []catalogJob{{addon: a, catalog: cat, extra: extra}}, 0, 0, 0)
	return rows[0], nil
}

// enoughRows: with this many rows ready, QuickBoard answers at the early mark.
const enoughRows = 4

// runCatalogs loads the catalogs, in order, a few at a time per add-on: a slow
// add-on with many catalogs only holds back its own. It answers when all are
// in, at the deadline (0: none), or at the early mark (0: none) if there are
// already enough rows to fill the screen; what is missing comes as Pending.
func (g *Aggregator) runCatalogs(ctx context.Context, jobs []catalogJob, limit int, deadline, early time.Duration) []CatalogRow {
	return g.loadCatalogs(ctx, jobs, limit, deadline, early, g.timeout, g.perAddon, enoughRows)
}

// warmPerAddon: the background warm-up asks each add-on for a few catalogs at
// a time. The slow ones get slower the more they are asked at once.
const warmPerAddon = 3

// loadCatalogs is runCatalogs with the wait for each catalog (each) and how many
// are asked at once to the same add-on; want is how many rows with something in
// them are enough at the early mark.
func (g *Aggregator) loadCatalogs(ctx context.Context, jobs []catalogJob, limit int, deadline, early, each time.Duration, perAddon, want int) []CatalogRow {
	rows := make([]CatalogRow, len(jobs))
	done := make([]bool, len(jobs))
	var mu sync.Mutex
	var wg sync.WaitGroup
	start := time.Now()
	load := func(i int) {
		j, t0 := jobs[i], time.Now()
		// Detached from the request: a catalog that misses the deadline
		// still lands in the cache for the next visit.
		cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), each)
		defer cancel()
		var resp stremio.CatalogResponse
		err := g.client.Get(cctx, j.addon.TransportURL, stremio.ResourcePath{
			Resource: stremio.ResourceCatalog, Type: j.catalog.Type, ID: j.catalog.ID, Extra: j.extra}, &resp)
		row := CatalogRow{Addon: refOf(j.addon), Type: j.catalog.Type, ID: j.catalog.ID, Name: catalogName(j.addon, j.catalog), Items: []stremio.MetaPreview{}, Section: SectionOf(j.addon, j.catalog)}
		row.DurationMs = time.Since(t0).Milliseconds()
		if err != nil {
			row.Error = errText(err)
		} else {
			items := cleanMetas(resp.Metas, j.catalog.Type)
			if row.Section != sectionAudio {
				g.titles.add(catalogKey(j.addon.TransportURL, j.catalog.Type, j.catalog.ID), fmt.Sprint(j.extra), items)
			}
			// Pages come in the size the add-on likes (20, 50, 100...): there
			// may be more after any page that brought something.
			if len(resp.Metas) > 0 && hasProp(j.catalog, "skip") {
				row.HasMore, row.NextSkip = true, skipOf(j.extra)+len(resp.Metas)
			}
			if limit > 0 && len(items) > limit {
				items = items[:limit]
			}
			row.Items = items
		}
		mu.Lock()
		rows[i], done[i] = row, true
		mu.Unlock()
	}
	queues := map[string][]int{}
	for i, j := range jobs {
		rows[i] = CatalogRow{Addon: refOf(j.addon), Type: j.catalog.Type, ID: j.catalog.ID, Name: catalogName(j.addon, j.catalog), Items: []stremio.MetaPreview{}, Section: SectionOf(j.addon, j.catalog)}
		queues[j.addon.TransportURL] = append(queues[j.addon.TransportURL], i)
	}
	for _, idx := range queues {
		next := make(chan int, len(idx))
		for _, i := range idx {
			next <- i
		}
		close(next)
		for range min(perAddon, len(idx)) {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for i := range next {
					load(i)
				}
			}()
		}
	}
	all := make(chan struct{})
	go func() { wg.Wait(); close(all) }()
	var timeout <-chan time.Time
	if deadline > 0 {
		t := time.NewTimer(deadline)
		defer t.Stop()
		timeout = t.C
	}
	var tick <-chan time.Time
	if early > 0 {
		t := time.NewTicker(early)
		defer t.Stop()
		tick = t.C
	}
	enough := func() bool {
		mu.Lock()
		defer mu.Unlock()
		n := 0
		for i := range rows {
			if done[i] && len(rows[i].Items) > 0 {
				n++
			}
		}
		return n >= want
	}
wait:
	for {
		select {
		case <-all:
			break wait
		case <-timeout:
			break wait
		case <-ctx.Done():
			break wait
		case <-tick:
			if enough() {
				break wait
			}
		}
	}
	mu.Lock()
	defer mu.Unlock()
	out := make([]CatalogRow, len(rows))
	for i := range rows {
		out[i] = rows[i]
		if !done[i] {
			out[i].Pending = true
			out[i].DurationMs = time.Since(start).Milliseconds()
		}
	}
	return out
}

// skipOf reads the skip extra of a request (0: first page).
func skipOf(extra []stremio.ExtraValue) int {
	for _, e := range extra {
		if e.Name == "skip" {
			n, _ := strconv.Atoi(e.Value)
			return max(n, 0)
		}
	}
	return 0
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

// MetaGrace is how long, once some add-on has the title, the ones before it in
// the collection order still have to answer.
const MetaGrace = 1200 * time.Millisecond

// Meta requests every supporting add-on concurrently and returns the best
// placed answer: the first in collection order, without letting a slow one
// hold the page once another has the title (it still lands in the cache, for
// the next visit).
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
		i    int
		meta *stremio.Meta
		att  Attempt
	}
	results := make(chan res, len(cands))
	start := time.Now()
	cctx, cancel := context.WithTimeout(ctx, g.timeout)
	defer cancel()
	for i, a := range cands {
		go func(i int, a addons.Installed) {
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
			results <- res{i: i, meta: r.Meta, att: at}
		}(i, a)
	}
	got := make([]*res, len(cands))
	best := -1
	var grace <-chan time.Time
	// settled: the best answer so far cannot be beaten by one still on its way.
	settled := func() bool {
		if best < 0 {
			return false
		}
		for i := range best {
			if got[i] == nil {
				return false
			}
		}
		return true
	}
	for n := 0; n < len(cands) && !settled(); n++ {
		select {
		case r := <-results:
			got[r.i] = &r
			if r.att.OK && (best < 0 || r.i < best) {
				best = r.i
				if grace == nil {
					t := time.NewTimer(MetaGrace)
					defer t.Stop()
					grace = t.C
				}
			}
			continue
		case <-grace:
		}
		break
	}
	out := &MetaResult{Attempts: []Attempt{}}
	for i, r := range got {
		if r != nil {
			out.Attempts = append(out.Attempts, r.att)
		} else if i < best {
			out.Attempts = append(out.Attempts, Attempt{Addon: refOf(cands[i]), Error: "slower than the others", DurationMs: time.Since(start).Milliseconds()})
		}
	}
	if best < 0 {
		return out, errors.New("no add-on returned metadata for this item")
	}
	m := got[best].meta
	if m.Type == "" {
		m.Type = typ
	}
	ref := got[best].att.Addon
	out.Meta, out.Addon = m, &ref
	sortVideos(m)
	return out, nil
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
	System     bool             `json:"system"`
	Score      float64          `json:"score"`             // routing score of the add-on for this kind
	Rank       int              `json:"rank"`              // 1 = best add-on for this kind right now
	Skipped    bool             `json:"skipped,omitempty"` // circuit open: add-on failing, not queried
	Pending    bool             `json:"pending,omitempty"` // slower than the others: still answering in the background
}

// StreamGrace is how long, after the first add-on returned streams, the
// others still get to join the answer (never beyond SoftTimeout). Short: the
// viewer is waiting on this to press play, and the slower add-ons keep
// answering in the background (the cache has them for the next request).
const StreamGrace = 700 * time.Millisecond

// LeaderGrace is the same once the best ranked add-on answered: just enough for
// the ones that are as fast, or already in the cache, not to be left out (the
// dubbed version is often in another add-on).
const LeaderGrace = 300 * time.Millisecond

// observe feeds the ranking with the outcome of a stream request.
func observe(r *routing.Tracker, a addons.Installed, kind, source string, d time.Duration, err error, streams []stremio.Stream) {
	if r == nil || !a.System {
		return // only system add-ons are ranked (personal add-ons stay private)
	}
	o := routing.Outcome{Source: source, Duration: d, Err: err != nil && !errors.Is(err, context.Canceled), Count: len(streams), Quality: -1}
	if err != nil && errors.Is(err, context.Canceled) {
		return // the user went away: says nothing about the add-on
	}
	for _, st := range streams {
		if q := routing.QualityOf(st.Name, st.Title, st.Description); q > o.Quality {
			o.Quality = q
		}
	}
	r.Observe(routing.Ref{Key: a.Key, Name: a.Manifest.Name, Logo: a.Manifest.Logo}, kind, o)
}

// Streams requests every add-on providing streams for the video, best ranked
// add-ons first. Add-ons whose circuit is open (failing repeatedly) are
// skipped while others remain. The answer comes as soon as everyone answered,
// LeaderGrace passed after the best ranked add-on returned streams (the slower
// ones would hardly beat it, and they keep answering in the background), StreamGrace passed after the
// first streams, or SoftTimeout passed with streams already found. Only streams
// this server can play (CanPlay) count as found.
func (g *Aggregator) Streams(ctx context.Context, list []addons.Installed, typ, videoID string) ([]AddonStreams, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceStream, Type: typ, ID: videoID}
	kind := routing.Kind(typ)
	var cands []addons.Installed
	for _, a := range list {
		if a.Manifest.IsResourceSupported(p) {
			cands = append(cands, a)
		}
	}
	if len(cands) == 0 {
		return []AddonStreams{}, ErrNoAddon
	}
	keys := make([]string, len(cands))
	for i, a := range cands {
		keys[i] = a.Key
	}
	order, open := g.Router.Order(kind, keys)
	allOpen := true
	for _, o := range open {
		allOpen = allOpen && o
	}

	out := make([]AddonStreams, len(cands))
	type done struct {
		i  int
		as AddonStreams
	}
	ch := make(chan done, len(cands))
	start := time.Now()
	running := 0
	for rank, i := range order {
		a := cands[i]
		score, _ := g.Router.Score(kind, a.Key)
		out[rank] = AddonStreams{Addon: refOf(a), Streams: []stremio.Stream{}, System: a.System, Score: score, Rank: rank + 1}
		if open[i] && !allOpen {
			out[rank].Skipped = true
			out[rank].Error = "fora do ar (falhou várias vezes seguidas): ignorado por enquanto"
			continue
		}
		running++
		go func(rank int, a addons.Installed) {
			// Detached from the request: a slow add-on finishes in the
			// background so the ranking and the cache learn from it.
			cctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), g.timeout)
			defer cancel()
			t0 := time.Now()
			var r stremio.StreamsResponse
			err := g.client.Get(cctx, a.TransportURL, p, &r)
			d := time.Since(t0)
			as := AddonStreams{Streams: []stremio.Stream{}, DurationMs: d.Milliseconds()}
			if err != nil {
				as.Error = errText(err)
			} else {
				for _, s := range r.Streams {
					if s.URL != "" || s.InfoHash != "" || s.YtID != "" || s.ExternalURL != "" || s.NzbURL != "" {
						as.Streams = append(as.Streams, s)
					}
				}
			}
			observe(g.Router, a, kind, routing.SourceRequest, d, err, as.Streams)
			ch <- done{rank, as}
		}(rank, a)
	}

	// The best ranked add-on that was asked: its streams almost end the wait.
	leader := -1
	for i := range out {
		if !out[i].Skipped {
			leader = i
			break
		}
	}

	// Deadline: SoftTimeout from the start, shortened to StreamGrace after the
	// first streams arrive (slower add-ons get a short chance to join).
	var soft <-chan time.Time
	var timer *time.Timer
	softAt := start.Add(g.SoftTimeout)
	if g.SoftTimeout > 0 {
		timer = time.NewTimer(g.SoftTimeout)
		defer timer.Stop()
		soft = timer.C
	}
	var led <-chan time.Time
	received, found, softPassed := 0, false, false
	some, extended := false, false // some: streams arrived, playable or not
	finished := make([]bool, len(out))
loop:
	for received < running {
		if softPassed && found {
			break
		}
		select {
		case d := <-ch:
			received++
			finished[d.i] = true
			o := &out[d.i]
			o.Streams, o.Error, o.DurationMs = d.as.Streams, d.as.Error, d.as.DurationMs
			some = some || len(o.Streams) > 0
			plays := g.canPlayAny(o.Streams)
			if !found && plays && timer != nil && !softPassed {
				if graceAt := time.Now().Add(StreamGrace); graceAt.Before(softAt) {
					timer.Reset(time.Until(graceAt))
				}
			}
			found = found || plays
			if d.i == leader && plays {
				t := time.NewTimer(LeaderGrace)
				defer t.Stop()
				led = t.C
			}
		case <-led:
			break loop
		case <-soft:
			if some && !found {
				if extended {
					break loop
				}
				extended = true // only streams that do not play here: one more turn for the slower add-ons
				timer.Reset(g.SoftTimeout)
				continue
			}
			softPassed, soft = true, nil
		case <-ctx.Done():
			break loop
		}
	}
	for i := range out {
		if !finished[i] && !out[i].Skipped {
			out[i].Pending = true
			out[i].DurationMs = time.Since(start).Milliseconds()
			out[i].Error = "mais lento que os outros: ainda respondendo"
		}
	}
	return out, nil
}

func (g *Aggregator) canPlayAny(streams []stremio.Stream) bool {
	return g.CanPlay == nil && len(streams) > 0 || g.CanPlay != nil && slices.ContainsFunc(streams, g.CanPlay)
}

// ProbeStreams requests streams from one add-on outside a user request
// (health checks), feeding the ranking with source.
func (g *Aggregator) ProbeStreams(ctx context.Context, a addons.Installed, typ, videoID, source string) (int, error) {
	p := stremio.ResourcePath{Resource: stremio.ResourceStream, Type: typ, ID: videoID}
	t0 := time.Now()
	var r stremio.StreamsResponse
	err := g.client.Get(ctx, a.TransportURL, p, &r)
	observe(g.Router, a, routing.Kind(typ), source, time.Since(t0), err, r.Streams)
	return len(r.Streams), err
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

// subtitlesEnough is how long the slow add-ons are waited for when another one
// already sent subtitles (the slow answer still lands in the cache).
const subtitlesEnough = 4 * time.Second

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
		i    int
		subs []AddonSubtitle
		att  Attempt
	}
	start := time.Now()
	results := make([]res, len(cands))
	answers := make(chan res, len(cands))
	for i, a := range cands {
		results[i].att = Attempt{Addon: refOf(a), Error: errText(context.DeadlineExceeded)}
		go func(i int, a addons.Installed) {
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
			answers <- res{i: i, subs: subs, att: at}
		}(i, a)
	}
	// The film is already playing: once there are subtitles to choose from, an
	// add-on that does not answer no longer holds the list of the others.
	enough := time.NewTimer(subtitlesEnough)
	defer enough.Stop()
	found, late := false, false
	for left := len(cands); left > 0 && !(late && found); {
		select {
		case r := <-answers:
			results[r.i], left = r, left-1
			found = found || len(r.subs) > 0
		case <-enough.C:
			late = true
		}
	}
	waited := time.Since(start).Milliseconds()
	for i := range results {
		if at := &results[i].att; !at.OK && at.DurationMs == 0 {
			at.DurationMs = waited
		}
	}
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
