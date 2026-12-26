package tmdb

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"github.com/dhqdev/vision/backend/internal/phrase"
)

// FoundPerson is an actor, director... whose name the search has.
type FoundPerson struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Photo string `json:"photo,omitempty"`
}

// Answer is what a search in plain words found.
type Answer struct {
	Titles []SearchItem // in the order asked for
	// Understood says it back ("Filmes de terror dos anos 90"); empty when the titles are of someone the search just named.
	Understood string
	People     []FoundPerson
}

const (
	// wishMax: titles answered to a wish (each one costs a request for its IMDb id, kept for a week).
	wishMax = 40
	// peopleMax: people shown.
	peopleMax = 6
)

// genreIDs: how TMDB numbers a genre of the phrase, for movies and for TV
// (several: all of them). TV has fewer genres; tvWords stands in for those.
var genreIDs = map[string]struct{ movie, tv int }{
	"action": {28, 10759}, "comedy": {35, 35}, "horror": {27, 0}, "drama": {18, 18}, "thriller": {53, 0}, "mystery": {9648, 9648},
	"scifi": {878, 10765}, "romance": {10749, 0}, "adventure": {12, 10759}, "animation": {16, 16}, "fantasy": {14, 10765},
	"crime": {80, 80}, "documentary": {99, 99}, "family": {10751, 10751}, "kids": {10751, 10762}, "war": {10752, 10768},
	"history": {36, 0}, "music": {10402, 0}, "western": {37, 37}, "reality": {0, 10764}, "soap": {0, 10766},
}

// tvWords are the keywords that say the genres TV does not have.
var tvWords = map[string][]string{
	"horror":   {"horror", "supernatural horror", "slasher", "zombie", "vampire", "haunted house"},
	"thriller": {"thriller", "psychological thriller", "suspense", "conspiracy", "serial killer"},
	"romance":  {"romance", "love", "romantic comedy", "love triangle", "romantic drama"},
	"history":  {"historical drama", "period drama", "historical fiction", "based on true story"},
	"music":    {"music", "musical", "band", "singer"},
}

// soapLands are where the soaps shown in Brazil come from, besides Brazil:
// "séries turcas" are mostly soaps, "séries brasileiras" are not the novelas.
var soapLands = []string{"MX", "TR", "CO", "AR", "PT"}

// Wished finds the titles a phrase asks for. named: the search was not a
// phrase, only words; then the titles are the ones of the person of that name, if any.
func (c *Client) Wished(ctx context.Context, query string, w phrase.Wish, named bool) (Answer, error) {
	if named {
		w = phrase.Wish{Name: query}
	}
	if w.Name == "" {
		items, err := c.wish(ctx, w)
		return Answer{Titles: items, Understood: w.Text()}, err
	}
	f, err := c.search(ctx, w.Name)
	if err != nil {
		return Answer{}, err
	}
	if w.Like {
		if len(f.byName) == 0 {
			return Answer{}, nil
		}
		x := f.byName[0]
		items, err := c.alike(ctx, x)
		w.Name = x.Name
		return Answer{Titles: items, Understood: w.Text()}, err
	}
	who := f.whoIs(w)
	if len(who) == 0 {
		return Answer{}, nil
	}
	items, err := c.titlesOf(ctx, who[0], w)
	a := Answer{Titles: items, People: who}
	if !named {
		w.Name = who[0].Name
		a.Understood = w.Text()
	}
	return a, err
}

// whoIs: the people with that name. A single word ("batman") has to be of
// someone better known than any title with it, unless the phrase says it is a person.
func (f nameSearch) whoIs(w phrase.Wish) []FoundPerson {
	words := plainWords(w.Name)
	var out []FoundPerson
	for _, p := range f.people {
		name := plainWords(p.Name)
		full := len(words) > 1 && len(words) >= len(name)-1
		if !w.Who && !full && !f.personFirst {
			continue
		}
		if startsAll(words, name) {
			out = append(out, p)
		}
	}
	if len(out) > peopleMax {
		out = out[:peopleMax]
	}
	return out
}

// startsAll: every word typed starts a word of the name ("wagner mou").
func startsAll(words, name []string) bool {
	return len(words) > 0 && !slices.ContainsFunc(words, func(w string) bool {
		return !slices.ContainsFunc(name, func(n string) bool { return strings.HasPrefix(n, w) })
	})
}

// plainWords: lower case and without accents.
func plainWords(s string) []string {
	var b strings.Builder
	for _, r := range norm.NFKD.String(strings.ToLower(s)) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		case !unicode.Is(unicode.Mn, r):
			b.WriteByte(' ')
		}
	}
	return strings.Fields(b.String())
}

// items keeps the titles of a wish at hand. They are looked up to the end even
// when who asked no longer waits: the next question finds them ready.
func (c *Client) items(ctx context.Context, key string, ttl time.Duration, load func(context.Context) ([]foundJSON, error)) ([]SearchItem, error) {
	v, err := c.cached(ctx, key, ttl, func(ctx context.Context) (any, error) {
		list, err := load(ctx)
		if err != nil {
			return nil, err
		}
		out, missed := c.searchItems(ctx, list, wishMax)
		if missed > len(list)/4 { // good for who is waiting, not to be kept
			return out, errors.New("tmdb did not answer for every title")
		}
		return out, nil
	})
	if out, _ := v.([]SearchItem); len(out) > 0 {
		return out, nil
	}
	return nil, err
}

// readable: the name is in our letters. TMDB answers the original one, in any
// alphabet, for a title nobody translated.
func readable(x foundJSON) bool {
	name := cmp.Or(x.Title, x.Name)
	return strings.ContainsFunc(name, func(r rune) bool { return unicode.Is(unicode.Latin, r) }) || !strings.ContainsFunc(name, unicode.IsLetter)
}

// wish lists what fits a wish with no name in it: movies and series in turns,
// or only what it asks for.
func (c *Client) wish(ctx context.Context, w phrase.Wish) ([]SearchItem, error) {
	kinds := []string{"movie", "tv"}
	switch w.Kind {
	case phrase.Movie:
		kinds = kinds[:1]
	case phrase.Series:
		kinds = kinds[1:]
	}
	return c.items(ctx, fmt.Sprintf("wish:%+v:%s", w, time.Now().Format(time.DateOnly)), 6*time.Hour, func(ctx context.Context) ([]foundJSON, error) {
		lists, errs := make([][]foundJSON, len(kinds)), make([]error, len(kinds))
		var wg sync.WaitGroup
		for i, kind := range kinds {
			wg.Add(1)
			go func() {
				defer wg.Done()
				lists[i], errs[i] = c.discover(ctx, kind, w, wishMax/len(kinds))
			}()
		}
		wg.Wait()
		var all []foundJSON
		for i := range wishMax {
			for _, l := range lists {
				if i < len(l) {
					all = append(all, l[i])
				}
			}
		}
		if len(all) == 0 {
			return nil, cmp.Or(errs...)
		}
		return all, nil
	})
}

// discover asks TMDB for the movies or the series that fit a wish.
func (c *Client) discover(ctx context.Context, kind string, w phrase.Wish, limit int) ([]foundJSON, error) {
	q, ok, err := c.discoverQuery(ctx, kind, w, time.Now())
	if err != nil || !ok {
		return nil, err
	}
	// "Os melhores": the ones many people voted for come first; among few titles, the others after them.
	floors := []string{"20"}
	if w.Order == phrase.Best {
		floors = []string{"800", "150", "20"}
	}
	var out []foundJSON
	for _, floor := range floors {
		q.Set("vote_count.gte", floor)
		more, err := c.pages(ctx, "discover/"+kind, q, limit)
		if err != nil {
			return out, err
		}
		for _, x := range more {
			if !slices.ContainsFunc(out, func(y foundJSON) bool { return y.ID == x.ID }) {
				x.MediaType = kind
				out = append(out, x)
			}
		}
		if len(out) >= 15 {
			break
		}
	}
	return out, nil
}

// pages reads the first pages of a list, 20 titles each, at once.
func (c *Client) pages(ctx context.Context, path string, q url.Values, limit int) ([]foundJSON, error) {
	n := (limit + 19) / 20
	lists, errs := make([][]foundJSON, n), make([]error, n)
	var wg sync.WaitGroup
	for i := range n {
		wg.Add(1)
		go func() {
			defer wg.Done()
			var raw struct {
				Results []foundJSON `json:"results"`
			}
			qq := url.Values{"page": {strconv.Itoa(i + 1)}}
			for k, v := range q {
				qq[k] = v
			}
			errs[i] = c.get(ctx, path, qq, &raw)
			lists[i] = raw.Results
		}()
	}
	wg.Wait()
	if errs[0] != nil {
		return nil, errs[0]
	}
	return slices.DeleteFunc(slices.Concat(lists...), func(x foundJSON) bool { return !readable(x) }), nil
}

// discoverQuery turns a wish into the filters of TMDB. false: it has nothing
// like that for this kind (a movie is never a soap opera).
func (c *Client) discoverQuery(ctx context.Context, kind string, w phrase.Wish, now time.Time) (url.Values, bool, error) {
	q := url.Values{"language": {"pt-BR"}, "include_adult": {"false"}, "sort_by": {"popularity.desc"}}
	date, tv := "primary_release_date", kind == "tv"
	if tv {
		date = "first_air_date"
	}
	var ids []string
	words := phrase.Words(w.Theme)
	for _, g := range w.Genres {
		id := genreIDs[g].movie
		if tv {
			id = genreIDs[g].tv
			if id == 0 && len(words) == 0 { // one list of keywords at a time: the theme's says more
				words = tvWords[g]
			}
		}
		if id != 0 {
			ids = append(ids, strconv.Itoa(id))
		} else if !tv || (w.Theme == "" && len(tvWords[g]) == 0) {
			return nil, false, nil
		}
	}
	if len(ids) > 0 {
		q.Set("with_genres", strings.Join(ids, ","))
	}
	soap := slices.Contains(w.Genres, "soap")
	if tv { // what is on every day would take the first places of any list: only for who asks for it
		out := "10763|10767" // news and talk shows
		if !slices.Contains(w.Genres, "reality") {
			out += "|10764"
		}
		if !soap && !slices.Contains(soapLands, w.Country) {
			out += "|10766"
		}
		q.Set("without_genres", out)
	}
	if len(words) > 0 {
		s, err := c.idsOf(ctx, "keyword", words)
		if err != nil || s == "" {
			return nil, false, err
		}
		q.Set("with_keywords", s)
	}
	if w.Studio != "" {
		s, err := c.idsOf(ctx, "company", phrase.Companies(w.Studio))
		if err != nil || s == "" {
			return nil, false, err
		}
		q.Set("with_companies", s)
	}
	if w.Service != 0 {
		q.Set("watch_region", Region)
		q.Set("with_watch_providers", strconv.Itoa(w.Service))
		q.Set("with_watch_monetization_types", "flatrate|free|ads")
	}
	switch {
	case w.Country != "":
		q.Set("with_origin_country", w.Country)
	case soap:
		q.Set("with_origin_country", "BR|"+strings.Join(soapLands, "|"))
	}
	if w.From != 0 {
		q.Set(date+".gte", fmt.Sprintf("%d-01-01", w.From))
	}
	if w.To != 0 {
		q.Set(date+".lte", fmt.Sprintf("%d-12-31", w.To))
	}
	switch w.Order {
	case phrase.Best:
		q.Set("sort_by", "vote_average.desc")
	case phrase.New:
		if w.From == 0 && w.To == 0 { // new is what came out in the last months, the best known first
			q.Set(date+".gte", now.AddDate(0, -8, 0).Format(time.DateOnly))
			q.Set(date+".lte", now.Format(time.DateOnly))
		}
	}
	if w.Short {
		if tv {
			q.Set("with_type", "2") // miniseries
		} else {
			q.Set("with_runtime.gte", "45")
			q.Set("with_runtime.lte", "95")
		}
	}
	return q, true, nil
}

// idsOf finds the TMDB numbers of keywords or companies by their exact names,
// joined as "any of them". The ones it does not know stay out.
func (c *Client) idsOf(ctx context.Context, what string, names []string) (string, error) {
	ids, errs := make([][]string, len(names)), make([]error, len(names))
	var wg sync.WaitGroup
	for i, name := range names {
		wg.Add(1)
		go func() {
			defer wg.Done()
			v, err := c.cached(ctx, what+":"+name, 30*24*time.Hour, func(ctx context.Context) (any, error) {
				var raw struct {
					Results []struct {
						ID   int    `json:"id"`
						Name string `json:"name"`
					} `json:"results"`
				}
				if err := c.get(ctx, "search/"+what, url.Values{"query": {name}}, &raw); err != nil {
					return nil, err
				}
				var out []string
				for _, x := range raw.Results {
					if strings.EqualFold(strings.TrimSpace(x.Name), name) {
						out = append(out, strconv.Itoa(x.ID))
					}
				}
				return out, nil
			})
			if errs[i] = err; err == nil {
				ids[i] = v.([]string)
			}
		}()
	}
	wg.Wait()
	all := slices.Concat(ids...)
	if len(all) == 0 {
		return "", cmp.Or(errs...)
	}
	return strings.Join(all, "|"), nil
}

// alike lists the titles TMDB recommends to who liked one.
func (c *Client) alike(ctx context.Context, x SearchItem) ([]SearchItem, error) {
	kind := "movie"
	if x.Type == "series" {
		kind = "tv"
	}
	return c.items(ctx, fmt.Sprintf("alike:%s:%d", kind, x.TMDBID), 24*time.Hour, func(ctx context.Context) ([]foundJSON, error) {
		list, err := c.pages(ctx, fmt.Sprintf("%s/%d/recommendations", kind, x.TMDBID), url.Values{"language": {"pt-BR"}}, wishMax)
		for i := range list {
			list[i].MediaType = cmp.Or(list[i].MediaType, kind)
		}
		return list, err
	})
}

/* ───────────── the titles of a person ───────────── */

// creditJSON is a title of a person, with what they did in it.
type creditJSON struct {
	foundJSON
	Votes     int    `json:"vote_count"`
	Character string `json:"character"`
	Order     int    `json:"order"`
	Episodes  int    `json:"episode_count"`
	Job       string `json:"job"`
}

// asSelf: in interviews, award shows and documentaries about them.
var asSelf = regexp.MustCompile(`(?i)\b(self|himself|herself|themselves|(ele|ela) mesm[oa]|si mesm[oa])\b`)

// titlesOf lists what a person acted in, directed or created, the best known
// first, keeping what the wish asks for besides the name.
func (c *Client) titlesOf(ctx context.Context, p FoundPerson, w phrase.Wish) ([]SearchItem, error) {
	w.Name = "" // the number of the person says it better
	return c.items(ctx, fmt.Sprintf("of:%d:%+v", p.ID, w), 24*time.Hour, func(ctx context.Context) ([]foundJSON, error) {
		var raw struct {
			Cast []creditJSON `json:"cast"`
			Crew []creditJSON `json:"crew"`
		}
		if err := c.get(ctx, fmt.Sprintf("person/%d/combined_credits", p.ID), url.Values{"language": {"pt-BR"}}, &raw); err != nil {
			return nil, err
		}
		raw.Crew = slices.DeleteFunc(raw.Crew, func(x creditJSON) bool { return x.Job != "Director" && x.Job != "Creator" })
		raw.Cast = slices.DeleteFunc(raw.Cast, func(x creditJSON) bool {
			return asSelf.MatchString(x.Character) || slices.Contains(x.GenreIDs, 10767) || slices.Contains(x.GenreIDs, 10763)
		})
		known := func(x creditJSON) int { // a small part in a famous title says less than the lead in another
			if x.Job == "" && (x.Order > 9 || (x.MediaType == "tv" && x.Episodes < 3)) {
				return x.Votes / 8
			}
			return x.Votes
		}
		list := slices.Concat(raw.Crew, raw.Cast)
		slices.SortStableFunc(list, func(a, b creditJSON) int {
			if w.Order == phrase.New {
				return cmp.Compare(released(b.foundJSON), released(a.foundJSON))
			}
			if w.Order == phrase.Best && a.Votes >= 100 && b.Votes >= 100 {
				return cmp.Compare(b.Vote, a.Vote)
			}
			return cmp.Compare(known(b), known(a))
		})
		var out []foundJSON
		seen := map[string]bool{}
		for _, x := range list {
			k := x.MediaType + strconv.Itoa(x.ID)
			if seen[k] || !fits(x.foundJSON, w) || !readable(x.foundJSON) {
				continue
			}
			seen[k] = true
			out = append(out, x.foundJSON)
		}
		return out, nil
	})
}

func released(x foundJSON) string { return cmp.Or(x.ReleaseDate, x.FirstAir) }

// fits: a title of the person is of the kind, genre and years asked for.
func fits(x foundJSON, w phrase.Wish) bool {
	tv := x.MediaType == "tv"
	if (w.Kind == phrase.Movie && tv) || (w.Kind == phrase.Series && !tv) {
		return false
	}
	for _, g := range w.Genres {
		id := genreIDs[g].movie
		if tv {
			id = genreIDs[g].tv
		}
		if id != 0 && !slices.Contains(x.GenreIDs, id) {
			return false
		}
	}
	if w.From != 0 || w.To != 0 {
		d := released(x)
		if len(d) < 4 || (w.From != 0 && d[:4] < strconv.Itoa(w.From)) || (w.To != 0 && d[:4] > strconv.Itoa(w.To)) {
			return false
		}
	}
	return true
}
