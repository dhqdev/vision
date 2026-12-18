// Package routing ranks the system add-ons per kind of content (movie,
// series, anime, live TV, radio, music...) from live measurements, so every
// request goes to the best add-on first and the user never has to choose.
//
// Every stream request, health check and playback report is an observation
// of an add-on for a kind. Each add-on gets a score from 0 to 100:
//
//	reliability  40  share of requests that answered (moving average)
//	speed        25  1 / (1 + latency/2s)
//	results      20  how many streams it returns (log scale, 20 = full)
//	quality      15  best resolution it returns (4K/1080p = full)
//
// When users report playback, whether the streams really played counts for
// a quarter of the score. With few samples the score is pulled toward a
// neutral 40 so a single lucky answer does not win.
//
// The leader of each kind changes when another add-on beats it by more than
// Hysteresis points (any margin while the leader has under 3 samples), or at
// once when the leader goes down. An add-on that
// fails FailThreshold times in a row is skipped (circuit breaker) for a
// cooldown that doubles up to MaxCooldown; after it, one request is let
// through and its answer closes or re-opens the circuit.
package routing

import (
	"encoding/json"
	"math"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Tunables.
const (
	alpha              = 0.25 // weight of the newest observation in the moving averages
	priorSamples       = 2.0  // samples worth of the neutral prior
	priorScore         = 40.0 // score of an add-on with no data
	Hysteresis         = 5.0  // points a challenger needs over an established leader
	establishedSamples = 3    // samples after which the leader is protected by Hysteresis
	FailThreshold      = 3    // consecutive errors that open the circuit
	BaseCooldown       = time.Minute
	MaxCooldown        = 30 * time.Minute
	maxChanges         = 100
	unknownQuality     = 0.6 // live TV/radio rarely tell their resolution
)

// Sources of an observation.
const (
	SourceRequest  = "request"
	SourceCheck    = "check"
	SourcePlayback = "playback"
)

// Ref identifies an add-on (never its transport URL: it may carry keys).
type Ref struct {
	Key  string `json:"key"`
	Name string `json:"name"`
	Logo string `json:"logo,omitempty"`
}

// Outcome is one observation.
type Outcome struct {
	Source   string
	Duration time.Duration
	Err      bool    // request failed (network, HTTP error, invalid answer)
	Count    int     // streams returned
	Quality  float64 // 0..1 best quality returned; < 0 unknown
	Played   bool    // playback reports: did the stream play?
}

// Stat is what is known about an add-on for a kind.
type Stat struct {
	Addon            Ref           `json:"addon"`
	Kind             string        `json:"kind"`
	Samples          int64         `json:"samples"`
	OK               int64         `json:"ok"`
	Fails            int64         `json:"fails"`
	LatencyMs        float64       `json:"latencyMs"`
	Reliability      float64       `json:"reliability"`
	Results          float64       `json:"results"`
	Quality          float64       `json:"quality"`
	Playback         float64       `json:"playback"`
	PlaybackSamples  int64         `json:"playbackSamples"`
	ConsecutiveFails int           `json:"consecutiveFails"`
	Cooldown         time.Duration `json:"cooldown"`
	OpenUntil        time.Time     `json:"openUntil"`
	LastAt           time.Time     `json:"lastAt"`
	LastOKAt         time.Time     `json:"lastOkAt"`
	LastSource       string        `json:"lastSource"`
	qualityKnown     bool
}

// Change records a switch of the best add-on for a kind.
type Change struct {
	At        time.Time `json:"at"`
	Kind      string    `json:"kind"`
	From      *Ref      `json:"from,omitempty"`
	To        Ref       `json:"to"`
	FromScore float64   `json:"fromScore"`
	ToScore   float64   `json:"toScore"`
	Reason    string    `json:"reason"`
}

// Entry is a ranked add-on.
type Entry struct {
	Stat
	Score       float64 `json:"score"`
	SpeedScore  float64 `json:"speedScore"`
	CircuitOpen bool    `json:"circuitOpen"`
	Leader      bool    `json:"leader"`
}

// Tracker keeps the statistics. The zero value is not usable: use New.
type Tracker struct {
	mu      sync.Mutex
	stats   map[string]*Stat // kind + "\x00" + key
	leaders map[string]string
	changes []Change
	now     func() time.Time
}

// New creates an empty tracker.
func New() *Tracker {
	return &Tracker{stats: map[string]*Stat{}, leaders: map[string]string{}, now: time.Now}
}

func id(kind, key string) string { return kind + "\x00" + key }

// Kind normalizes a Stremio content type into a routing kind.
func Kind(typ string) string {
	t := strings.ToLower(strings.TrimSpace(typ))
	if t == "" {
		return "other"
	}
	return t
}

func ewma(old, v float64, first bool) float64 {
	if first {
		return v
	}
	return old*(1-alpha) + v*alpha
}

// Observe records an outcome of add-on ref for kind.
func (t *Tracker) Observe(ref Ref, kind string, o Outcome) {
	if t == nil || ref.Key == "" {
		return
	}
	kind = Kind(kind)
	t.mu.Lock()
	defer t.mu.Unlock()
	now := t.now()
	st := t.stats[id(kind, ref.Key)]
	if st == nil {
		st = &Stat{Addon: ref, Kind: kind, Playback: -1}
		t.stats[id(kind, ref.Key)] = st
	}
	if ref.Name != "" {
		st.Addon = ref
	}
	st.LastAt, st.LastSource = now, o.Source

	if o.Source == SourcePlayback {
		v := 0.0
		if o.Played {
			v = 1
		}
		st.Playback = ewma(st.Playback, v, st.PlaybackSamples == 0)
		st.PlaybackSamples++
		t.updateLeader(kind)
		return
	}

	first := st.Samples == 0
	st.Samples++
	if o.Err {
		st.Fails++
		st.Reliability = ewma(st.Reliability, 0, first)
		st.ConsecutiveFails++
		if st.ConsecutiveFails >= FailThreshold {
			if st.Cooldown == 0 {
				st.Cooldown = BaseCooldown
			} else if now.After(st.OpenUntil) { // failed again after the cooldown
				st.Cooldown = min(st.Cooldown*2, MaxCooldown)
			}
			st.OpenUntil = now.Add(st.Cooldown)
		}
	} else {
		st.OK++
		st.LastOKAt = now
		st.ConsecutiveFails, st.Cooldown, st.OpenUntil = 0, 0, time.Time{}
		rel := 1.0
		if o.Count == 0 {
			rel = 0.3 // answered, but had nothing for this title
		}
		st.Reliability = ewma(st.Reliability, rel, first)
		ms := float64(o.Duration.Milliseconds())
		st.LatencyMs = ewma(st.LatencyMs, ms, st.OK == 1)
		st.Results = ewma(st.Results, float64(o.Count), st.OK == 1)
		if o.Count > 0 && o.Quality >= 0 {
			st.Quality = ewma(st.Quality, o.Quality, !st.qualityKnown)
			st.qualityKnown = true
		}
	}
	t.updateLeader(kind)
}

func (t *Tracker) scoreOf(st *Stat) (score, speed float64) {
	if st.Samples == 0 && st.PlaybackSamples == 0 {
		return priorScore, 0
	}
	if st.OK > 0 {
		speed = 1 / (1 + st.LatencyMs/2000)
	}
	res := math.Min(1, math.Log1p(st.Results)/math.Log1p(20))
	q := unknownQuality
	if st.qualityKnown || st.Quality > 0 {
		q = st.Quality
	}
	raw := 40*st.Reliability + 25*speed + 20*res + 15*q
	if st.PlaybackSamples > 0 {
		raw = raw*0.75 + 25*st.Playback
	}
	n := float64(st.Samples)
	score = (raw*n + priorScore*priorSamples) / (n + priorSamples)
	return math.Round(score*10) / 10, math.Round(speed*1000) / 1000
}

func (t *Tracker) open(st *Stat) bool {
	return !st.OpenUntil.IsZero() && t.now().Before(st.OpenUntil)
}

// updateLeader re-evaluates the best add-on of kind (t.mu held).
func (t *Tracker) updateLeader(kind string) {
	var best *Stat
	bestScore := -1.0
	for _, st := range t.stats {
		if st.Kind != kind || st.Samples == 0 || t.open(st) {
			continue
		}
		if s, _ := t.scoreOf(st); s > bestScore || (s == bestScore && best != nil && st.Addon.Key < best.Addon.Key) {
			best, bestScore = st, s
		}
	}
	cur := t.leaders[kind]
	if best == nil || best.Addon.Key == cur {
		return
	}
	ch := Change{At: t.now(), Kind: kind, To: best.Addon, ToScore: bestScore}
	if cur == "" {
		ch.Reason = "primeira medição"
	} else {
		old := t.stats[id(kind, cur)]
		switch {
		case old == nil:
			ch.Reason = "o anterior saiu"
		case t.open(old):
			ch.Reason = "o anterior está fora do ar"
		default:
			oldScore, _ := t.scoreOf(old)
			margin := Hysteresis
			if old.Samples < establishedSamples {
				margin = 0.1 // the leader is barely measured: the better one takes over
			}
			if bestScore < oldScore+margin {
				return // not better enough: avoid flapping
			}
			ch.Reason = "nota maior (mais rápido/mais resultados)"
		}
		if old != nil {
			r := old.Addon
			ch.From = &r
			ch.FromScore, _ = t.scoreOf(old)
		}
	}
	t.leaders[kind] = best.Addon.Key
	t.changes = append(t.changes, ch)
	if len(t.changes) > maxChanges {
		t.changes = t.changes[len(t.changes)-maxChanges:]
	}
}

// Score returns the current score of key for kind (the neutral prior if
// unknown) and whether its circuit is open.
func (t *Tracker) Score(kind, key string) (float64, bool) {
	if t == nil {
		return priorScore, false
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	st := t.stats[id(Kind(kind), key)]
	if st == nil {
		return priorScore, false
	}
	s, _ := t.scoreOf(st)
	return s, t.open(st)
}

// Leader returns the best add-on key for kind ("" if none yet).
func (t *Tracker) Leader(kind string) string {
	if t == nil {
		return ""
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if k := t.leaders[Kind(kind)]; k != "" {
		if st := t.stats[id(Kind(kind), k)]; st != nil && !t.open(st) {
			return k
		}
	}
	return ""
}

// Order sorts keys best first for kind: by score, add-ons with an open
// circuit last (they are skipped unless nothing else is left). Unknown
// add-ons get the neutral prior, so new ones are tried with mid priority.
// Ties keep the given order.
func (t *Tracker) Order(kind string, keys []string) (order []int, open []bool) {
	order = make([]int, len(keys))
	open = make([]bool, len(keys))
	scores := make([]float64, len(keys))
	for i, k := range keys {
		order[i] = i
		scores[i], open[i] = t.Score(kind, k)
	}
	sort.SliceStable(order, func(a, b int) bool {
		ia, ib := order[a], order[b]
		if open[ia] != open[ib] {
			return !open[ia]
		}
		return scores[ia] > scores[ib]
	})
	return order, open
}

// Ranking lists the add-ons of kind, best first. keep filters add-on keys
// (nil keeps all).
func (t *Tracker) Ranking(kind string, keep func(key string) bool) []Entry {
	if t == nil {
		return []Entry{}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	kind = Kind(kind)
	out := []Entry{}
	for _, st := range t.stats {
		if st.Kind != kind || (keep != nil && !keep(st.Addon.Key)) {
			continue
		}
		s, sp := t.scoreOf(st)
		out = append(out, Entry{Stat: *st, Score: s, SpeedScore: sp, CircuitOpen: t.open(st), Leader: t.leaders[kind] == st.Addon.Key && !t.open(st)})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].CircuitOpen != out[j].CircuitOpen {
			return !out[i].CircuitOpen
		}
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		return out[i].Addon.Name < out[j].Addon.Name
	})
	return out
}

// Kinds lists the kinds with data.
func (t *Tracker) Kinds() []string {
	if t == nil {
		return []string{}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	seen := map[string]bool{}
	out := []string{}
	for _, st := range t.stats {
		if !seen[st.Kind] {
			seen[st.Kind] = true
			out = append(out, st.Kind)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		return kindOrder(out[i]) < kindOrder(out[j]) || kindOrder(out[i]) == kindOrder(out[j]) && out[i] < out[j]
	})
	return out
}

func kindOrder(k string) int {
	for i, v := range []string{"movie", "series", "anime", "tv", "channel", "radio", "music", "podcast"} {
		if v == k {
			return i
		}
	}
	return 100
}

// Changes returns the latest switches, newest first, optionally filtered.
func (t *Tracker) Changes(keep func(key string) bool) []Change {
	if t == nil {
		return []Change{}
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	out := []Change{}
	for i := len(t.changes) - 1; i >= 0; i-- {
		if keep == nil || keep(t.changes[i].To.Key) {
			out = append(out, t.changes[i])
		}
	}
	return out
}

// Forget drops everything known about an add-on (removed from the system).
func (t *Tracker) Forget(key string) {
	if t == nil {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	kinds := map[string]bool{}
	for k, st := range t.stats {
		if st.Addon.Key == key {
			kinds[st.Kind] = true
			delete(t.stats, k)
		}
	}
	for kind := range kinds {
		if t.leaders[kind] == key {
			delete(t.leaders, kind)
		}
		t.updateLeader(kind)
	}
}

// Reset clears all statistics.
func (t *Tracker) Reset() {
	if t == nil {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.stats, t.leaders, t.changes = map[string]*Stat{}, map[string]string{}, nil
}

type snapshot struct {
	Stats   []snapStat        `json:"stats"`
	Leaders map[string]string `json:"leaders"`
	Changes []Change          `json:"changes"`
}

type snapStat struct {
	Stat
	QualityKnown bool `json:"qualityKnown"`
}

// Snapshot serializes the tracker (to survive restarts).
func (t *Tracker) Snapshot() []byte {
	if t == nil {
		return []byte("{}")
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	s := snapshot{Leaders: t.leaders, Changes: t.changes}
	for _, st := range t.stats {
		s.Stats = append(s.Stats, snapStat{Stat: *st, QualityKnown: st.qualityKnown})
	}
	b, _ := json.Marshal(s)
	return b
}

// Restore loads a snapshot.
func (t *Tracker) Restore(b []byte) error {
	var s snapshot
	if err := json.Unmarshal(b, &s); err != nil {
		return err
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	t.stats = map[string]*Stat{}
	for _, ss := range s.Stats {
		st := ss.Stat
		st.qualityKnown = ss.QualityKnown
		t.stats[id(st.Kind, st.Addon.Key)] = &st
	}
	t.leaders = map[string]string{}
	for k, v := range s.Leaders {
		t.leaders[k] = v
	}
	t.changes = s.Changes
	return nil
}

var (
	reUHD = regexp.MustCompile(`(?i)\b(2160p?|4k|uhd)\b`)
	reFHD = regexp.MustCompile(`(?i)\b1080[pi]?\b`)
	reHD  = regexp.MustCompile(`(?i)\b720p?\b`)
	reSD  = regexp.MustCompile(`(?i)\b(480p?|576p?|360p?|sd|dvdrip|cam|ts)\b`)
)

// QualityOf estimates, from a stream's name/title, how good it is (0..1);
// -1 when nothing is said.
func QualityOf(texts ...string) float64 {
	s := strings.Join(texts, " ")
	switch {
	case reUHD.MatchString(s):
		return 1
	case reFHD.MatchString(s):
		return 0.9
	case reHD.MatchString(s):
		return 0.7
	case reSD.MatchString(s):
		return 0.4
	}
	return -1
}
