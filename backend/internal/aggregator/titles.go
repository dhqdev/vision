package aggregator

import (
	"hash/fnv"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// A busca enquanto se digita. Todo título que passa por um catálogo ou por uma
// busca fica aqui, na memória: dá para responder a cada letra sem esperar os
// add-ons, e achar o título mesmo com erro de digitação, sem acento ou com as
// palavras juntas. Quem busca só vê o que veio dos add-ons que ele tem.

// maxTitles bounds the index; past it, the titles seen longest ago go away.
const maxTitles = 40_000

// maxAnswers bounds the fingerprints of answers already indexed.
const maxAnswers = 8_000

// maxAliases bounds the titles with names in other languages.
const maxAliases = 20_000

type titleKey struct{ typ, id string }

// titleName is a title as one catalog calls it (add-ons differ: "The Matrix", "Matrix").
type titleName struct {
	catalog string
	meta    stremio.MetaPreview
	words   []string
	joined  string
}

type titleEntry struct {
	names []titleName
	seen  uint64
}

type titleIndex struct {
	mu      sync.RWMutex
	titles  map[titleKey]*titleEntry
	aliases map[titleKey][]titleName // the same titles in other languages, see LearnNames
	known   map[string]uint64        // fingerprint of the last answer of each request: the same one is not indexed again
	counter uint64
}

func newTitleIndex() *titleIndex {
	return &titleIndex{titles: map[titleKey]*titleEntry{}, aliases: map[titleKey][]titleName{}, known: map[string]uint64{}}
}

func catalogKey(transportURL, typ, id string) string {
	return transportURL + "\x00" + typ + "\x00" + id
}

// add records the titles of an answer; request tells answers of the same catalog apart (search, page).
func (x *titleIndex) add(catalog, request string, items []stremio.MetaPreview) {
	h := fnv.New64a()
	for _, m := range items {
		_, _ = h.Write([]byte(m.ID + "\x00" + m.Name + "\x00"))
	}
	sum, req := h.Sum64(), catalog+"\x00"+request
	x.mu.RLock()
	same := x.known[req] == sum
	x.mu.RUnlock()
	if same || len(items) == 0 {
		return
	}
	names := make([]titleName, len(items))
	for i, m := range items {
		w := titleWords(m.Name)
		names[i] = titleName{catalog: catalog, meta: m.Preview(), words: w, joined: strings.Join(w, "")}
	}
	x.mu.Lock()
	defer x.mu.Unlock()
	x.counter++
	if len(x.known) > maxAnswers {
		clear(x.known)
	}
	x.known[req] = sum
	for i, m := range items {
		if names[i].joined == "" {
			continue
		}
		k := titleKey{m.Type, m.ID}
		e := x.titles[k]
		if e == nil {
			e = &titleEntry{}
			x.titles[k] = e
		}
		e.seen = x.counter
		// Copied, not changed in place: a search may be reading the old list.
		if at := slices.IndexFunc(e.names, func(n titleName) bool { return n.catalog == catalog }); at >= 0 {
			e.names = slices.Clone(e.names)
			e.names[at] = names[i]
		} else {
			e.names = append(slices.Clip(e.names), names[i])
		}
	}
	if len(x.titles) > maxTitles {
		x.trim()
	}
}

// trim drops the quarter of the titles seen longest ago.
func (x *titleIndex) trim() {
	ages := make([]uint64, 0, len(x.titles))
	for _, e := range x.titles {
		ages = append(ages, e.seen)
	}
	slices.Sort(ages)
	limit, drop := ages[len(ages)/4], len(ages)/4
	for k, e := range x.titles {
		if drop > 0 && e.seen <= limit {
			delete(x.titles, k)
			drop--
		}
	}
	clear(x.known)
}

// Suggest finds, among the titles already seen in the catalogs of these
// add-ons, the ones that match what is being typed, best first. keep (nil:
// all) leaves titles out (kids profiles). corrected is the query with its
// typos fixed, when nothing matches it as typed.
func (g *Aggregator) Suggest(list []addons.Installed, query, typ, section string, limit int, keep func(stremio.MetaPreview) bool) (items []stremio.MetaPreview, corrected string) {
	q := parseQuery(query)
	if len(q.words) == 0 {
		return []stremio.MetaPreview{}, ""
	}
	allowed := map[string]int{}
	for _, a := range list {
		for _, c := range a.Manifest.Catalogs {
			if (typ == "" || c.Type == typ) && inSection(a, c, section) {
				allowed[catalogKey(a.TransportURL, c.Type, c.ID)] = len(allowed)
			}
		}
	}
	type hit struct {
		meta  stremio.MetaPreview
		m     match
		found int
	}
	var hits []hit
	g.titles.mu.RLock()
	for k, e := range g.titles.titles {
		best, place, found := match{}, len(allowed), 0
		var meta *stremio.MetaPreview
		for i := range e.names {
			n := &e.names[i]
			p, ok := allowed[n.catalog]
			if !ok {
				continue
			}
			found++
			if p < place { // the name the person sees is the one of their first add-on
				place, meta = p, &n.meta
			}
			if m := q.match(n.words, n.joined, n.meta); m.score > best.score {
				best = m
			}
		}
		if meta != nil { // by its name in another language too
			for i := range g.titles.aliases[k] {
				n := &g.titles.aliases[k][i]
				if m := q.match(n.words, n.joined, *meta); m.score > best.score {
					best = m
				}
			}
		}
		if best.score > 0 && (keep == nil || keep(*meta)) {
			hits = append(hits, hit{*meta, best, found})
		}
	}
	g.titles.mu.RUnlock()
	sort.Slice(hits, func(i, j int) bool {
		a, b := hits[i], hits[j]
		if a.m.score != b.m.score {
			return a.m.score > b.m.score
		}
		if a.found != b.found { // in more catalogs: better known
			return a.found > b.found
		}
		if a.meta.Name != b.meta.Name {
			return a.meta.Name < b.meta.Name
		}
		return a.meta.Type+a.meta.ID < b.meta.Type+b.meta.ID
	})
	items = make([]stremio.MetaPreview, 0, min(len(hits), limit))
	for i, h := range hits {
		if i == 0 && h.m.typos {
			corrected = strings.Join(h.m.fixed, " ")
		}
		if len(items) == limit {
			break
		}
		items = append(items, h.meta)
	}
	return withoutTwins(items), corrected
}

// LearnNames records the other names of a title (Portuguese, English, the
// original one), so that it is found by any of them as the person types. They
// add to the ones already recorded.
func (g *Aggregator) LearnNames(typ, id string, names []string) {
	list := make([]titleName, 0, len(names))
	for _, n := range names {
		if w := titleWords(n); len(w) > 0 {
			list = append(list, titleName{words: w, joined: strings.Join(w, "")})
		}
	}
	if len(list) == 0 {
		return
	}
	x := g.titles
	x.mu.Lock()
	defer x.mu.Unlock()
	if len(x.aliases) >= maxAliases {
		clear(x.aliases)
	}
	k := titleKey{typ, id}
	all := slices.Clone(x.aliases[k]) // copied: a search may be reading the old list
	for _, n := range list {
		if len(all) < 6 && !slices.ContainsFunc(all, func(o titleName) bool { return o.joined == n.joined }) {
			all = append(all, n)
		}
	}
	x.aliases[k] = all
}

// Reference is a title that TMDB found for the search, with its names in the
// languages it knows. It tells what the add-ons found by another name from what
// they answered just to answer something.
type Reference struct {
	Meta   stremio.MetaPreview
	Names  []string
	TMDBID int
	Person bool // found by someone in it, not by its name
	Wish   Wish // what a search in plain words asked for ("filmes de terror")
}

// Wish is how sure it is that a title is what the phrase asks for.
type Wish int

const (
	MaybeWished Wish = iota + 1 // the words may be a name too ("natal"): after the titles that have them all
	Wished                      // "comédias dos anos 90": only a title with exactly that name comes before
)

// Scores of the titles TMDB vouches for whose names do not look like the query:
// after every match by name, before nothing. The ones of a wish go among the names.
const (
	personScore      = 30
	otherScore       = 20
	wishedScore      = 99
	maybeWishedScore = 75
)

// RankSearch joins the answers of a search (each list in its own order) without
// repeating titles, best match first. queries are the words typed and, when
// they had typos, the right ones. Many add-ons answer a search with whatever is
// popular: once something matches, what does not match is left out. When
// nothing does, it stays only if TMDB had no say (sure is false).
func RankSearch(queries []string, refs []Reference, sure bool, lists ...[]stremio.MetaPreview) []stremio.MetaPreview {
	qs := make([]parsedQuery, len(queries))
	for i, s := range queries {
		qs[i] = parseQuery(s)
	}
	score := func(name string, m stremio.MetaPreview) (best float64) {
		w := titleWords(name)
		for i := range qs {
			best = max(best, qs[i].match(w, strings.Join(w, ""), m).score)
		}
		return best
	}
	type vouched struct {
		score float64
		name  string
	}
	byKey, imdb := map[titleKey]vouched{}, map[titleKey]string{}
	for _, r := range refs {
		k := titleKey{r.Meta.Type, r.Meta.ID}
		v := vouched{score: otherScore, name: r.Meta.Name}
		switch {
		case r.Wish == Wished:
			v.score = wishedScore
		case r.Wish == MaybeWished:
			v.score = maybeWishedScore
		case r.Person:
			v.score = personScore
		}
		for _, n := range r.Names {
			v.score = max(v.score, score(n, r.Meta))
		}
		v.score = max(v.score, byKey[k].score)
		byKey[k] = v
		if r.TMDBID > 0 {
			imdb[titleKey{r.Meta.Type, "tmdb:" + strconv.Itoa(r.TMDBID)}] = r.Meta.ID
		}
	}
	type ranked struct {
		meta  stremio.MetaPreview
		score float64
	}
	var all []ranked
	at := map[titleKey]int{}
	add := func(m stremio.MetaPreview, fromAddon bool) {
		k := titleKey{m.Type, m.ID}
		if id, ok := imdb[k]; ok { // the same title under its TMDB number
			k.id = id
		}
		sc := score(m.Name, m)
		if v, ok := byKey[k]; ok {
			sc, m.Name = max(sc, v.score), v.name // the name in Portuguese
		}
		i, ok := at[k]
		if !ok {
			at[k] = len(all)
			all = append(all, ranked{m, sc})
			return
		}
		all[i].score = max(all[i].score, sc)
		if fromAddon && m.ID == k.id && all[i].meta.ID != k.id {
			all[i].meta = m
		}
	}
	for _, l := range lists {
		for _, m := range l {
			add(m, true)
		}
	}
	for _, r := range refs {
		add(r.Meta, false)
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].score > all[j].score })
	matched := len(all) > 0 && all[0].score > 0
	out := make([]stremio.MetaPreview, 0, len(all))
	for _, r := range all {
		switch {
		case r.score > 0 || (!matched && !sure):
		case matched || !animeID.MatchString(r.meta.ID) || len(out) >= 10:
			continue
		}
		out = append(out, r.meta)
	}
	return withoutTwins(out)
}

// animeID: anime add-ons use the Japanese names, which TMDB does not know in our letters.
var animeID = regexp.MustCompile(`^(kitsu|mal|anilist|anidb):`)

// withoutTwins drops the second copy of a title that two add-ons number
// differently: same type, name and year, and not both with an IMDb id (those
// are really two titles).
func withoutTwins(list []stremio.MetaPreview) []stremio.MetaPreview {
	at := map[string]int{}
	out := make([]stremio.MetaPreview, 0, len(list))
	for _, m := range list {
		year := string(m.ReleaseInfo)
		if len(year) < 4 {
			out = append(out, m)
			continue
		}
		k := m.Type + "\x00" + strings.Join(titleWords(m.Name), " ") + "\x00" + year[:4]
		imdb := strings.HasPrefix(m.ID, "tt")
		i, seen := at[k]
		switch {
		case !seen:
			at[k] = len(out)
		case !imdb:
			continue
		case !strings.HasPrefix(out[i].ID, "tt"):
			out[i] = m
			continue
		}
		out = append(out, m)
	}
	return out
}

/* ───────────── o que foi digitado ───────────── */

// smallWords help when they match and do not get in the way when they do not.
var smallWords = map[string]bool{
	"o": true, "a": true, "os": true, "as": true, "um": true, "uma": true, "de": true, "da": true, "do": true, "das": true, "dos": true,
	"e": true, "em": true, "no": true, "na": true, "the": true, "of": true, "and": true, "an": true, "in": true,
}

// typeWords: "filme do batman", "série dark" say what is wanted, not its name.
var typeWords = map[string]string{
	"filme": "movie", "filmes": "movie", "movie": "movie", "movies": "movie", "film": "movie", "films": "movie",
	"serie": "series", "series": "series", "seriado": "series", "seriados": "series", "novela": "series", "novelas": "series",
	"anime": "", "animes": "", "assistir": "", "ver": "", "dublado": "", "dublada": "", "legendado": "", "legendada": "", "completo": "", "completa": "", "online": "",
	"watch": "", "dubbed": "", "subtitled": "",
}

// romans: "rocky ii" and "rocky 2" are the same title. Single letters stay out (V, X are names).
var romans = map[string]string{"ii": "2", "iii": "3", "iv": "4", "vi": "6", "vii": "7", "viii": "8", "ix": "9", "xi": "11", "xii": "12"}

var yearWord = regexp.MustCompile(`^(19[2-9]\d|20[0-4]\d)$`)

type parsedQuery struct {
	words  []string // what has to be in the name
	joined string
	typ    string // movie or series, when the query says so
	year   string
	// asIs: every word typed, for titles that really have "filme" or a year in the name.
	asIs       []string
	asIsJoined string
}

// titleWords: lower case, no accents, only letters and digits.
func titleWords(s string) []string {
	var b strings.Builder
	for _, r := range norm.NFKD.String(strings.ToLower(s)) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		case unicode.Is(unicode.Mn, r) || r == '\'' || r == '’':
		case r == '&':
			b.WriteString(" e ")
		default:
			b.WriteByte(' ')
		}
	}
	w := strings.Fields(b.String())
	for i := range w {
		if n, ok := romans[w[i]]; ok {
			w[i] = n
		}
	}
	return w
}

func parseQuery(s string) parsedQuery {
	all := titleWords(s)
	if len(all) > 12 {
		all = all[:12]
	}
	q := parsedQuery{asIs: all, asIsJoined: strings.Join(all, "")}
	for i, w := range all {
		// The word still being typed may be the start of a name ("ver" → "Verônica").
		done := i < len(all)-1 || i > 0
		if t, ok := typeWords[w]; ok && done && len(all) > 1 {
			if t != "" {
				q.typ = t
			}
			continue
		}
		if len(all) > 1 && yearWord.MatchString(w) {
			q.year = w
			continue
		}
		q.words = append(q.words, w)
	}
	meaning := slices.ContainsFunc(q.words, func(w string) bool { return !smallWords[w] })
	if !meaning { // only "filme de", "ver": the words are the name after all
		q.words, q.typ, q.year = all, "", ""
	}
	q.joined = strings.Join(q.words, "")
	return q
}

/* ───────────── o quanto combina ───────────── */

type match struct {
	score float64 // 0: does not match
	typos bool    // some word only matches with a letter changed
	fixed []string
}

func (q *parsedQuery) match(words []string, joined string, m stremio.MetaPreview) match {
	best := matchWords(q.words, q.joined, words, joined)
	if len(q.asIs) != len(q.words) {
		if asIs := matchWords(q.asIs, q.asIsJoined, words, joined); !asIs.typos && asIs.score > best.score {
			return asIs
		}
	}
	if best.score == 0 {
		return best
	}
	if q.year != "" {
		switch rel := string(m.ReleaseInfo); {
		case strings.HasPrefix(rel, q.year):
			best.score += 12
		case rel != "":
			best.score -= 12
		}
	}
	if q.typ != "" && m.Type != q.typ {
		best.score -= 15
	}
	best.score = max(best.score, 1)
	return best
}

// matchWords compares the words typed with the ones of a title. Bands: 100 the
// whole name, 90 its start, 80 every word, 70 words glued together or split,
// 50 with typos. The last word may be half typed.
func matchWords(q []string, qJoined string, t []string, tJoined string) match {
	if len(q) == 0 || len(t) == 0 {
		return match{}
	}
	if qJoined == tJoined {
		return match{score: 100, fixed: q}
	}
	// Shorter names first among equals: "dark" → "Dark" before "Dark Matter: ...".
	tie := 5 * float64(len(qJoined)) / float64(max(len(qJoined), len(tJoined)))
	total, got, typos, used, order := 0.0, 0.0, 0, 0, true
	fixed := make([]string, len(q))
	last := -1
	for i, w := range q {
		weight := 1.0
		if smallWords[w] {
			weight = 0.15
		}
		total += weight
		fixed[i] = w
		value, at, typo := bestWord(w, t, i == len(q)-1)
		if at < 0 {
			continue
		}
		got += weight * value
		if typo {
			typos++
			fixed[i] = t[at]
		}
		if at <= last {
			order = false
		}
		last = at
		used++
	}
	missing := total - got
	// Every real word has to be there; from three on, one may be wrong.
	loose := 0.35
	if total >= 3 {
		loose = 1.2
	}
	if used > 0 && missing <= loose && got >= 0.6*total {
		base := 80.0
		if typos > 0 {
			base = 50
		} else if missing > 0.5 {
			base = 40
		} else if order && startsWith(q, t) {
			base = 90
		}
		if !order {
			base -= 4
		}
		return match{score: base + tie - 10*missing/total, typos: typos > 0, fixed: fixed}
	}
	// "homemaranha", "break ing bad".
	if len(qJoined) >= 5 {
		if i := strings.Index(tJoined, qJoined); i >= 0 {
			base := 70.0
			if i > 0 {
				base = 62
			}
			return match{score: base + tie, fixed: q}
		}
		if k := allowedTypos(qJoined); k > 0 && len(q) <= 2 && prefixDistance(qJoined, tJoined, k) <= k {
			return match{score: 42 + tie, typos: true, fixed: t}
		}
	}
	return match{}
}

// startsWith: the words typed are the beginning of the title (leading articles aside).
func startsWith(q, t []string) bool {
	trim := func(w []string) []string {
		for len(w) > 1 && smallWords[w[0]] {
			w = w[1:]
		}
		return w
	}
	q, t = trim(q), trim(t)
	return len(t) > 0 && len(q) > 0 && strings.HasPrefix(t[0], q[0])
}

// bestWord finds the word of the title closest to w. Only the word being typed
// (open) may match just the start of a long one freely.
func bestWord(w string, t []string, open bool) (value float64, at int, typo bool) {
	at = -1
	for i, x := range t {
		v := 0.0
		switch {
		case w == x:
			return 1, i, false
		case strings.HasPrefix(x, w):
			switch {
			case open:
				v = 0.95
			case len(w) >= 3:
				v = 0.85
			}
		case len(w) >= 5 && strings.HasPrefix(w, x) && len(x) >= len(w)-1 && len(x) >= 4:
			v = 0.85 // plural: "jogos" for "Jogo"
		}
		if v > value {
			value, at, typo = v, i, false
		}
	}
	if at >= 0 {
		return value, at, false
	}
	k := allowedTypos(w)
	if k == 0 {
		return 0, -1, false
	}
	for i, x := range t {
		if len(x) < 3 {
			continue
		}
		d := k + 1
		if n := len(x) - len(w); n >= -k && n <= k {
			d = distance(w, x, k)
		}
		if d > k && open && len(w) >= 5 && len(x) > len(w) {
			d = prefixDistance(w, x, k)
		}
		if d > k {
			continue
		}
		if v := 1 - 0.15*float64(d); v > value {
			value, at, typo = v, i, true
		}
	}
	return value, at, typo
}

// allowedTypos: short words have to be right ("lost" is not "last").
func allowedTypos(w string) int {
	switch n := len(w); {
	case unicode.IsDigit(rune(w[0])) || n < 4:
		return 0
	case n < 8:
		return 1
	}
	return 2
}

// distance counts the letters to change, add, remove or swap to go from a to b,
// giving up (k+1) once it is over k.
func distance(a, b string, k int) int {
	d := lastRow(a, b, k)
	if d == nil {
		return k + 1
	}
	return min(d[len(b)], k+1)
}

// prefixDistance is the distance between a and the closest beginning of b.
func prefixDistance(a, b string, k int) int {
	if len(b) > len(a)+k {
		b = b[:len(a)+k]
	}
	d := lastRow(a, b, k)
	if d == nil {
		return k + 1
	}
	return slices.Min(d)
}

// lastRow is the last line of the edit distance table (optimal string alignment).
func lastRow(a, b string, k int) []int {
	// The first letter is rarely the wrong one; asking for it (or for the second
	// one, when they were swapped) keeps strangers out and the scan fast.
	if len(a) < 2 || len(b) < 2 || (a[0] != b[0] && a[1] != b[1] && a[0] != b[1]) {
		return nil
	}
	before, prev, cur := make([]int, len(b)+1), make([]int, len(b)+1), make([]int, len(b)+1)
	for j := range prev {
		prev[j] = j
	}
	for i := 1; i <= len(a); i++ {
		cur[0] = i
		low := i
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			v := min(prev[j]+1, cur[j-1]+1, prev[j-1]+cost)
			if i > 1 && j > 1 && a[i-1] == b[j-2] && a[i-2] == b[j-1] {
				v = min(v, before[j-2]+1)
			}
			cur[j] = v
			low = min(low, v)
		}
		if low > k {
			return nil
		}
		before, prev, cur = prev, cur, before
	}
	return prev
}
