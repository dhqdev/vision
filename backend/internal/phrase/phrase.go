// Package phrase understands a search in plain words, the way people type it or
// say it to the TV: "comédia dos anos 90", "filmes de terror de 2023", "séries
// coreanas na Netflix", "filmes com Wagner Moura", "parecidos com Matrix". It
// only reads the words (words.go); the tmdb package finds the titles.
package phrase

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// Kinds of title.
const (
	Movie  = "movie"
	Series = "series"
)

// Orders a phrase can ask for.
const (
	Best    = "best"
	New     = "new"
	Popular = "popular"
)

// classicsUntil: "clássicos" and "antigos" are the ones released up to this year.
const classicsUntil = 1985

// maxWords bounds what is read of a phrase.
const maxWords = 16

// Wish is what a phrase asks for.
type Wish struct {
	Kind     string   // Movie, Series or "" (either)
	Genres   []string // keys of the table of genres
	From, To int      // years, 0: any
	Country  string   // ISO 3166-1
	Theme    string   // key of the table of themes
	Studio   string   // key of the table of studios
	Service  int      // TMDB number of a streaming service
	Order    string   // Best, New, Popular or "" (well known first)
	Short    bool     // up to an hour and a half
	// Name are the words that say nothing else: who is in it or, with Like, a title.
	Name string
	Like bool // others like the title in Name
	// Who: Name is of a person ("com X", "do diretor X").
	Who bool
	// Sure: the phrase makes clear that Name is a name ("filmes com X", "filme do X"); otherwise all of it may be a title.
	Sure bool
	// Clear: the phrase asks for a kind of title, not for a name that happens to have those words ("Guerra", "Natal").
	Clear bool
}

// word is one word typed, as it was and as it is compared.
type word struct{ typed, plain string }

// split cuts a phrase in words; hyphens and signs separate them.
func split(s string) []word {
	var out []word
	s = strings.ReplaceAll(s, "+", " plus ") // "Disney+", "Apple TV+"
	for _, f := range strings.FieldsFunc(s, func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && !unicode.Is(unicode.Mn, r) && r != '\'' && r != '’' && r != '&' && r != '.'
	}) {
		if p := plain(f); p != "" {
			out = append(out, word{strings.Trim(f, ".'’"), p})
		}
	}
	if len(out) > maxWords {
		out = out[:maxWords]
	}
	return out
}

// plain: lower case, no accents, only letters and digits.
func plain(s string) string {
	var b strings.Builder
	for _, r := range norm.NFKD.String(strings.ToLower(s)) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		case r == '&':
			b.WriteByte('e')
		}
	}
	return b.String()
}

// pieces is every way of saying something, by its words without accents.
var pieces = func() map[string]piece {
	m := map[string]piece{}
	add := func(p piece, words ...string) {
		for _, w := range words {
			if _, taken := m[w]; taken {
				panic("phrase: two meanings for " + w)
			}
			m[w] = p
		}
	}
	for _, x := range genres {
		w := Wish{Genres: []string{x.key}}
		if x.key == "soap" || x.key == "reality" {
			w.Kind = Series
		}
		add(piece{wish: w}, x.words...)
	}
	for _, x := range countries {
		add(piece{wish: Wish{Country: x.code}}, append([]string{key(x.they), key(x.she)}, x.words...)...)
	}
	for _, x := range themes {
		add(piece{wish: Wish{Theme: x.key}}, x.words...)
	}
	for _, x := range studios {
		add(piece{wish: Wish{Studio: x.key}}, x.words...)
	}
	for _, x := range services {
		add(piece{wish: Wish{Service: x.id}}, x.words...)
	}
	for _, x := range said {
		add(x.piece, x.words...)
	}
	return m
}()

// longest is how many words the longest piece has.
var longest = func() int {
	n := 0
	for k := range pieces {
		n = max(n, strings.Count(k, " ")+1)
	}
	return n
}()

func key(s string) string {
	var p []string
	for _, w := range split(s) {
		p = append(p, w.plain)
	}
	return strings.Join(p, " ")
}

var (
	yearRe  = regexp.MustCompile(`^(19[2-9]\d|20[0-4]\d)$`)
	tenRe   = regexp.MustCompile(`^(19[2-9]0|20[0-4]0|[2-9]0)s?$`)
	numbers = map[string]int{"vinte": 1920, "trinta": 1930, "quarenta": 1940, "cinquenta": 1950, "sessenta": 1960, "setenta": 1970, "oitenta": 1980, "noventa": 1990}
)

// decade reads "90", "90s", "1990", "noventa" and "2000": the first year of it.
func decade(w string) int {
	if n, ok := numbers[w]; ok {
		return n
	}
	if !tenRe.MatchString(w) {
		return 0
	}
	n, _ := strconv.Atoi(strings.TrimSuffix(w, "s"))
	if n < 100 {
		n += 1900
	}
	return n
}

// years reads a period at the start of w: how many words it takes and the years.
func years(w []word, now time.Time) (n, from, to int) {
	at := func(i int) string {
		if i < len(w) {
			return w[i].plain
		}
		return ""
	}
	year := func(i int) int {
		if yearRe.MatchString(at(i)) {
			y, _ := strconv.Atoi(at(i))
			return y
		}
		return 0
	}
	this := now.Year()
	two := at(0) + " " + at(1)
	switch {
	case at(0) == "anos" || at(0) == "decada":
		i := 1
		for at(i) == "de" || at(i) == "dos" || at(i) == "anos" {
			i++
		}
		if d := decade(at(i)); d > 0 {
			return i + 1, d, d + 9
		}
	case two == "ano passado":
		return 2, this - 1, this - 1
	case two == "deste ano" || two == "desse ano" || two == "este ano" || two == "esse ano":
		return 2, this, this
	case at(0) == "entre" && year(1) > 0 && at(2) == "e" && year(3) >= year(1):
		return 4, year(1), year(3)
	case year(0) > 0 && (at(1) == "a" || at(1) == "ate") && year(2) >= year(0):
		return 3, year(0), year(2)
	case (at(0) == "depois" || at(0) == "partir") && at(1) == "de" && year(2) > 0:
		return 3, year(2), 0
	case at(0) == "desde" && year(1) > 0:
		return 2, year(1), 0
	case at(0) == "antes" && at(1) == "de" && year(2) > 0:
		return 3, 0, year(2) - 1
	case at(0) == "ate" && year(1) > 0:
		return 2, 0, year(1)
	case strings.HasSuffix(at(0), "s") && decade(at(0)) > 0:
		return 1, decade(at(0)), decade(at(0)) + 9
	case year(0) > 0:
		return 1, year(0), year(0)
	}
	return 0, 0, 0
}

// join adds what one piece asks for to the wish; false when it already asks for something else there.
func (w *Wish) join(p Wish) bool {
	switch {
	case p.Country != "" && w.Country != "" && p.Country != w.Country,
		p.Theme != "" && w.Theme != "",
		p.Studio != "" && w.Studio != "",
		p.Service != 0 && w.Service != 0,
		p.To != 0 && (w.From != 0 || w.To != 0):
		return false
	}
	switch {
	case p.Kind == "":
	case w.Kind == "":
		w.Kind = p.Kind
	}
	for _, g := range p.Genres {
		if !slices.Contains(w.Genres, g) {
			w.Genres = append(w.Genres, g)
		}
	}
	if p.Country != "" {
		w.Country = p.Country
	}
	if p.Theme != "" {
		w.Theme = p.Theme
	}
	if p.Studio != "" {
		w.Studio = p.Studio
	}
	if p.Service != 0 {
		w.Service = p.Service
	}
	if p.Order != "" && w.Order == "" {
		w.Order = p.Order
	}
	if p.To != 0 {
		w.To = p.To
	}
	w.Short = w.Short || p.Short
	return true
}

// asksSomething: more than a kind of title and a name.
func (w Wish) asksSomething() bool {
	return len(w.Genres) > 0 || w.From != 0 || w.To != 0 || w.Country != "" || w.Theme != "" || w.Studio != "" || w.Service != 0 || w.Order != "" || w.Short
}

// Parse reads a phrase. false: it is just a name, as far as the words tell.
func Parse(s string, now time.Time) (Wish, bool) {
	words := split(s)
	w, ok := read(words, now, false)
	if ok && w.Name == "" {
		return w, true
	}
	// With a typo ("commedia") or the last word half typed ("filmes de terr"): only when every word then makes sense
	// and one read as it is written already asks for a kind of title ("guerra nas estrelas" has "estreias" in it).
	if loose, fine := read(words, now, true); fine && loose.Name == "" && loose.Clear && (w.Kind != "" || w.From != 0 || w.To != 0) {
		return loose, true
	}
	return w, ok
}

// read goes through the words. loose forgives typos and an unfinished last word.
func read(words []word, now time.Time, loose bool) (Wish, bool) {
	var w Wish
	var name []string
	var held []string // small words after a name: they only stay if the name goes on
	kinds := map[string]bool{}
	facets, plural, marker, ofYear := 0, false, false, false
	leave := func(x word, small bool) {
		if small {
			if len(name) > 0 {
				held = append(held, x.typed)
			}
			return
		}
		name = append(append(name, held...), x.typed)
		held = nil
	}
	for i := 0; i < len(words); {
		if n, from, to := years(words[i:], now); n > 0 && w.From == 0 && w.To == 0 {
			w.From, w.To = from, to
			// "1917" and "2012" are titles too: a bare year only counts after "de" or when it is a period.
			ofYear = n > 1 || from != to || (i > 0 && slices.Contains([]string{"de", "do", "em", "ano"}, words[i-1].plain))
			facets++
			i += n
			continue
		}
		n, p, found := longestPiece(words[i:])
		if !found && loose && len(name) == 0 {
			if q, ok := guess(words[i].plain, i == len(words)-1); ok {
				n, p, found = 1, q, true
			}
		}
		if !found {
			leave(words[i], false)
			i++
			continue
		}
		switch p.role {
		case filler:
			for _, x := range words[i : i+n] {
				leave(x, true)
			}
		case who, like:
			if i+n >= len(words) || (p.role == like && marker) { // "com" at the end: nobody yet
				for _, x := range words[i : i+n] {
					leave(x, true)
				}
				break
			}
			if len(name) > 0 { // "Dona Flor com ...": part of the name
				for _, x := range words[i : i+n] {
					leave(x, false)
				}
				break
			}
			marker, w.Like, w.Who = true, p.role == like, p.role == who
			if w.Like { // everything after it is the title
				for _, x := range words[i+n:] {
					small := false
					if q, ok := pieces[x.plain]; ok && len(name) == 0 {
						small = q.role == filler && slices.Contains([]string{"o", "a", "os", "as", "filme", "serie"}, x.plain)
					}
					leave(x, small)
				}
				i = len(words)
				continue
			}
		default:
			if len(name) > 0 && !marker && len(kinds) == 0 || !w.join(p.wish) { // in the middle of a name
				for _, x := range words[i : i+n] {
					leave(x, false)
				}
				break
			}
			if p.wish.Kind != "" && len(p.wish.Genres) == 0 && p.wish.Country == "" {
				kinds[p.wish.Kind] = true
				plural = plural || strings.HasSuffix(words[i].plain, "s")
			} else {
				facets++
			}
			held = nil
		}
		i += n
	}
	if len(kinds) > 1 {
		w.Kind = "" // "filmes e séries"
	}
	w.Name = strings.Join(name, " ")
	if w.From != 0 && w.From == w.To && !ofYear && facets == 1 && !plural && w.Name == "" { // "1917", "filme 2012": a title
		return Wish{}, false
	}
	w.Sure = w.Name != "" && (marker || len(kinds) > 0)
	w.Clear = facets > 1 || (len(kinds) > 0 && (facets > 0 || plural))
	switch {
	case w.Name == "":
		return w, w.asksSomething() || plural
	case w.Like:
		return w, true
	}
	return w, w.Sure || w.asksSomething()
}

// longestPiece finds the longest run of words that means something.
func longestPiece(w []word) (int, piece, bool) {
	for n := min(longest, len(w)); n > 0; n-- {
		p := make([]string, n)
		for i := range p {
			p[i] = w[i].plain
		}
		if x, ok := pieces[strings.Join(p, " ")]; ok {
			return n, x, true
		}
	}
	return 0, piece{}, false
}

// guess is the piece a word may be: one with a letter wrong or, for the last one, a name being typed.
func guess(w string, last bool) (piece, bool) {
	if len(w) >= 4 && last {
		for _, s := range suggested {
			if strings.HasPrefix(s.word, w) && !strings.Contains(s.word, " ") {
				return pieces[s.word], true
			}
		}
	}
	if len(w) < 5 {
		return piece{}, false
	}
	for _, s := range suggested {
		if s.word[0] == w[0] && nearly(w, s.word) {
			return pieces[s.word], true
		}
	}
	return piece{}, false
}

// nearly: one letter more, less, changed or swapped with the next.
func nearly(a, b string) bool {
	if len(a) > len(b) {
		a, b = b, a
	}
	if len(b)-len(a) > 1 {
		return false
	}
	i := 0
	for i < len(a) && a[i] == b[i] {
		i++
	}
	if len(a) < len(b) {
		return a[i:] == b[i+1:]
	}
	if i >= len(a)-1 || a[i+1:] == b[i+1:] {
		return true
	}
	return a[i] == b[i+1] && a[i+1] == b[i] && a[i+2:] == b[i+2:]
}

/* ───────────── back to words ───────────── */

// called: the wish is said by what the titles of the genre are called ("novelas").
func (g genre) called(w Wish) bool {
	return g.noun != "" && slices.Contains(w.Genres, g.key) && (w.Kind == "" || pieces[g.words[0]].wish.Kind == w.Kind)
}

// Text says the wish in Portuguese: "Os melhores filmes brasileiros de comédia
// dos anos 90". Parse understands it again, except for the name.
func (w Wish) Text() string {
	if w.Like {
		return "Parecidos com " + w.Name
	}
	they, noun := true, "Filmes e séries"
	switch w.Kind {
	case Movie:
		noun = "Filmes"
	case Series:
		they, noun = false, "Séries"
	}
	novos, novas := "novos", "novas"
	form := func(m, f string) string {
		if they {
			return m
		}
		return f
	}
	classics := w.To == classicsUntil && w.From == 0 && w.Order == Best
	rest := w.Genres
	if w.Country == "JP" && slices.Contains(rest, "animation") {
		rest = slices.DeleteFunc(slices.Clone(rest), func(g string) bool { return g == "animation" })
		noun, they = "Animes", true
	}
	for _, g := range genres {
		if noun != "Animes" && g.called(w) {
			rest = slices.DeleteFunc(slices.Clone(rest), func(k string) bool { return k == g.key })
			noun, they = g.noun, !g.fem
			novos, novas = "recentes", "recentes"
			if g.key == "comedy" && slices.Equal(rest, []string{"romance"}) {
				noun, rest = "Comédias românticas", nil
			}
			break
		}
	}
	var b strings.Builder
	switch {
	case w.Order == Best && !classics:
		b.WriteString(form("Os melhores ", "As melhores ") + strings.ToLower(noun[:1]) + noun[1:])
	default:
		b.WriteString(noun)
	}
	add := func(s string) { b.WriteString(" " + s) }
	if noun != "Animes" {
		for _, c := range countries {
			if c.code == w.Country {
				add(form(c.they, c.she))
			}
		}
	}
	var names []string
	for _, k := range rest {
		for _, g := range genres {
			switch {
			case g.key != k:
			case g.they != "":
				add(form(g.they, g.she))
			default:
				names = append(names, g.name)
			}
		}
	}
	switch {
	case classics:
		add(form("clássicos", "clássicas"))
	case w.Order == New:
		add(form(novos, novas))
	case w.Order == Popular:
		add(form("mais vistos", "mais vistas"))
	}
	if w.Short {
		add(form("curtos", "curtas"))
	}
	switch {
	case slices.Equal(names, []string{"comédia", "romance"}):
		add("de comédia romântica")
	case len(names) > 0:
		add("de " + strings.Join(names, " e "))
	}
	for _, t := range themes {
		if t.key == w.Theme {
			add(t.name)
		}
	}
	for _, s := range studios {
		if s.key == w.Studio {
			add(s.name)
		}
	}
	switch {
	case classics:
	case w.From != 0 && w.From == w.To:
		add(fmt.Sprintf("de %d", w.From))
	case w.From != 0 && w.To == w.From+9 && w.From%10 == 0:
		if w.From < 2000 {
			add(fmt.Sprintf("dos anos %d", w.From-1900))
		} else {
			add(fmt.Sprintf("dos anos %d", w.From))
		}
	case w.From != 0 && w.To != 0:
		add(fmt.Sprintf("de %d a %d", w.From, w.To))
	case w.From != 0:
		add(fmt.Sprintf("desde %d", w.From))
	case w.To != 0:
		add(fmt.Sprintf("até %d", w.To))
	}
	for _, s := range services {
		if s.id == w.Service {
			add(s.name)
		}
	}
	if w.Name != "" {
		add("com " + w.Name)
	}
	return b.String()
}

/* ───────────── while it is being typed ───────────── */

// suggestion is a word that completes a phrase, in the order they are offered.
type suggestion struct{ word string }

var suggested = func() []suggestion {
	var out []suggestion
	add := func(words []string) {
		for _, w := range words {
			out = append(out, suggestion{w})
		}
	}
	for _, x := range genres {
		add(x.words)
	}
	for _, x := range countries {
		add([]string{key(x.they), key(x.she)})
		add(x.words)
	}
	for _, x := range themes {
		add(x.words)
	}
	for _, x := range studios {
		add(x.words)
	}
	for _, x := range services {
		add(x.words)
	}
	for _, x := range said {
		if x.role == asks {
			add(x.words)
		}
	}
	return out
}()

// Suggest completes what is being typed: "filmes de te" → "Filmes de terror".
// A phrase that is already whole gets more precise ones: "filmes de terror" →
// "Filmes de terror dos anos 90". Each answer is a phrase that Parse understands.
func Suggest(s string, now time.Time, limit int) []string {
	words := split(s)
	if len(words) == 0 {
		return nil
	}
	half := words[len(words)-1].plain
	var before Wish
	if len(words) > 1 {
		if n, p, found := longestPiece(words[len(words)-2:]); found && n == 2 && p.role == like {
			return nil // "parecidos com": a name comes next
		}
		before, _ = read(words[:len(words)-1], now, false)
	}
	// One letter says enough after "filmes de"; and that "de" is not the start of another word.
	unfinished := before.Name == "" && (len(half) > 1 || before.Kind != "") && !(len(half) < 3 && pieces[half].role == filler)
	whole, ok := read(words, now, false)
	ok = ok && whole.Name == ""
	var out []string
	add := func(w Wish) {
		if t := w.Text(); len(out) < limit && !slices.Contains(out, t) && (!ok || t != whole.Text()) {
			out = append(out, t)
		}
	}
	for _, x := range suggested {
		if !unfinished || !strings.HasPrefix(x.word, half) {
			continue
		}
		w := before
		w.Genres = slices.Clone(before.Genres)
		if had := w.Text(); !w.join(pieces[x.word].wish) || (w.Text() == had && len(words) > 1) {
			continue
		}
		add(w)
	}
	if ok {
		for _, w := range whole.further() {
			add(w)
		}
	}
	return out
}

// further are the wishes one step more precise than this one, each asking for something it does not say yet.
func (w Wish) further() []Wish {
	var out []Wish
	add := func(p Wish) {
		x := w
		x.Genres = slices.Clone(w.Genres)
		if x.join(p) {
			x.From = max(x.From, p.From)
			out = append(out, x)
		}
	}
	if w.Kind == "" && !slices.ContainsFunc(genres, func(g genre) bool { return g.only && slices.Contains(w.Genres, g.key) }) {
		add(Wish{Kind: Movie})
		add(Wish{Kind: Series})
	}
	if len(w.Genres) == 0 && w.Theme == "" && w.Studio == "" {
		first := "comedy"
		if slices.Contains([]string{"KR", "TR", "MX", "IN"}, w.Country) { // what they are known for here
			first = "romance"
		}
		add(Wish{Genres: []string{first}})
		add(Wish{Genres: []string{"horror"}})
	}
	if w.From == 0 && w.To == 0 && w.Order == "" {
		add(Wish{Order: New})
		if w.Country == "" {
			add(Wish{From: 1990, To: 1999})
		}
	}
	if w.Order == "" {
		add(Wish{Order: Best})
	}
	if w.Service == 0 && w.Studio == "" {
		add(Wish{Service: services[0].id})
	}
	return out
}

// Words are the keywords TMDB files a theme under; nil for one it does not know.
func Words(theme string) []string {
	for _, t := range themes {
		if t.key == theme {
			return t.keywords
		}
	}
	return nil
}

// Companies are the names of the companies of a studio.
func Companies(studioKey string) []string {
	for _, s := range studios {
		if s.key == studioKey {
			return s.companies
		}
	}
	return nil
}
