package tmdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/phrase"
)

// wishTMDB is a fake TMDB for the searches in plain words: every title has an
// IMDb id made of its number, and the filters asked for are kept.
type wishTMDB struct {
	mu    sync.Mutex
	asked map[string][]url.Values
	slow  time.Duration // how long each IMDb id takes
	fail  bool          // no IMDb id is told
}

func newWishTMDB(t *testing.T) (*Client, *wishTMDB) {
	t.Helper()
	f := &wishTMDB{asked: map[string][]url.Values{}}
	title := func(id int, kind, name, date string, votes int, genres ...int) map[string]any {
		return map[string]any{"id": id, "media_type": kind, "title": name, "poster_path": "/p.jpg", "release_date": date, "vote_count": votes, "vote_average": float64(id%10) / 2, "genre_ids": genres}
	}
	page := func(l ...map[string]any) map[string]any { return map[string]any{"results": l} }
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		q.Del("api_key")
		f.mu.Lock()
		f.asked[r.URL.Path] = append(f.asked[r.URL.Path], q)
		f.mu.Unlock()
		var out any
		var id int
		var kind string
		if n, _ := fmt.Sscanf(strings.ReplaceAll(r.URL.Path, "/", " "), "%s %d external_ids", &kind, &id); n == 2 && strings.HasSuffix(r.URL.Path, "external_ids") {
			time.Sleep(f.slow)
			f.mu.Lock()
			fail := f.fail
			f.mu.Unlock()
			if fail {
				w.WriteHeader(http.StatusTooManyRequests)
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]string{"imdb_id": fmt.Sprintf("tt%07d", id)})
			return
		}
		switch r.URL.Path {
		case "/discover/movie":
			out = page(title(11, "", "Filme A", "1995-01-01", 900, 27), title(12, "", "Filme B", "1996-01-01", 500, 27))
			if q.Get("vote_count.gte") == "150" { // fewer votes, better marks
				out = page(title(13, "", "Filme C", "1996-01-01", 200, 27), title(11, "", "Filme A", "1995-01-01", 900, 27))
			}
			if q.Get("page") != "1" {
				out = page()
			}
		case "/discover/tv":
			out = page(title(20, "", "忍たま乱太郎", "1993-01-01", 300, 16), title(21, "", "Série A", "1997-01-01", 300, 18))
			if q.Get("page") != "1" {
				out = page()
			}
		case "/search/keyword":
			out = map[string]any{"results": []map[string]any{{"id": 1, "name": "outra coisa"}, {"id": 100 + len(q.Get("query")), "name": strings.ToUpper(q.Get("query"))}}}
		case "/search/company":
			out = map[string]any{"results": []map[string]any{{"id": 420, "name": "Marvel Studios"}, {"id": 7, "name": "Marvel Studios Brasil"}}}
		case "/search/multi":
			switch strings.ToLower(q.Get("query")) {
			case "wagner moura":
				out = page(map[string]any{"id": 52583, "media_type": "person", "name": "Wagner Moura", "popularity": 9.0, "profile_path": "/w.jpg"},
					map[string]any{"id": 9, "media_type": "person", "name": "Outro Wagner", "popularity": 3.0})
			case "batman":
				out = page(title(268, "movie", "Batman", "1989-06-23", 7000), map[string]any{"id": 10, "media_type": "person", "name": "Batman Souza", "popularity": 2.0})
			case "matrix":
				out = page(title(603, "movie", "Matrix", "1999-03-31", 26000))
			default:
				out = page()
			}
		case "/person/52583/combined_credits":
			small := title(33, "movie", "Ponta", "2020-01-01", 4000, 28)
			small["order"] = 40
			self := title(34, "tv", "Entrevista", "2021-01-01", 9000, 35)
			self["character"] = "Self - Guest"
			talk := title(35, "tv", "Programa", "2021-01-01", 9000, 10767)
			directed := title(36, "movie", "Marighella", "2019-02-14", 700, 18)
			directed["job"] = "Director"
			written := title(37, "movie", "Só Escreveu", "2019-02-14", 9999, 18)
			written["job"] = "Writer"
			out = map[string]any{
				"cast": []map[string]any{small, self, talk, title(31, "movie", "Tropa de Elite", "2007-10-12", 2600, 28, 80), title(32, "tv", "Narcos", "2015-08-28", 5000, 80)},
				"crew": []map[string]any{directed, written, directed},
			}
			out.(map[string]any)["cast"].([]map[string]any)[4]["episode_count"] = 20
		case "/movie/603/recommendations":
			out = page(title(41, "", "Parecido", "2003-01-01", 100))
			if q.Get("page") != "1" {
				out = page()
			}
		default:
			t.Errorf("unexpected request: %s", r.URL)
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode(out)
	}))
	old := Base
	Base = srv.URL + "/"
	t.Cleanup(func() { srv.Close(); Base = old })
	return New(srv.Client(), []string{"good"}), f
}

func (f *wishTMDB) last(path string) url.Values {
	f.mu.Lock()
	defer f.mu.Unlock()
	if l := f.asked[path]; len(l) > 0 {
		return l[len(l)-1]
	}
	return nil
}

func ask(t *testing.T, c *Client, s string) (Answer, string) {
	t.Helper()
	w, ok := phrase.Parse(s, time.Now())
	a, err := c.Wished(context.Background(), s, w, !ok)
	if err != nil {
		t.Fatalf("%q: %v", s, err)
	}
	var names []string
	for _, x := range a.Titles {
		names = append(names, x.Name)
	}
	return a, strings.Join(names, ", ")
}

func TestWishedDiscovers(t *testing.T) {
	c, f := newWishTMDB(t)
	a, names := ask(t, c, "terror dos anos 90")
	if names != "Filme A, Série A, Filme B" || a.Understood != "Filmes e séries de terror dos anos 90" || a.Titles[1].Type != "series" || a.Titles[0].ID != "tt0000011" {
		t.Fatalf("%q %q %+v", names, a.Understood, a.Titles)
	}
	q := f.last("/discover/movie")
	if q.Get("with_genres") != "27" || q.Get("primary_release_date.gte") != "1990-01-01" || q.Get("primary_release_date.lte") != "1999-12-31" || q.Get("sort_by") != "popularity.desc" {
		t.Fatalf("movies asked = %v", q)
	}
	// TV has no horror genre: its keywords stand in for it.
	if q = f.last("/discover/tv"); q.Get("with_genres") != "" || !strings.Contains(q.Get("with_keywords"), "106|") || q.Get("first_air_date.gte") != "1990-01-01" {
		t.Fatalf("series asked = %v", q)
	}

	if _, names = ask(t, c, "filmes da Marvel na Disney+"); names != "Filme A, Filme B" {
		t.Fatalf("only movies = %q", names)
	}
	if q = f.last("/discover/movie"); q.Get("with_companies") != "420" || q.Get("with_watch_providers") != "337" || q.Get("watch_region") != "BR" {
		t.Fatalf("studio and service asked = %v", q)
	}

	// The best ones: well voted first, fewer votes only when there are too few titles.
	if _, names = ask(t, c, "melhores filmes brasileiros de comédia"); names != "Filme A, Filme B, Filme C" {
		t.Errorf("the best = %q", names)
	}
	if q = f.last("/discover/movie"); q.Get("sort_by") != "vote_average.desc" || q.Get("vote_count.gte") != "20" || q.Get("with_origin_country") != "BR" || q.Get("with_genres") != "35" {
		t.Fatalf("best asked = %v", q)
	}
	// A movie is never a soap opera, even when the phrase does not say it is a series.
	n := len(f.asked["/discover/movie"])
	if _, names = ask(t, c, "novelas brasileiras"); names != "Série A" || len(f.asked["/discover/movie"]) != n {
		t.Fatalf("soap operas = %q", names)
	}

	// What is on every day only for who asks for it, and the soaps shown here for who does not say from where.
	for s, want := range map[string][2]string{
		"séries brasileiras":  {"10763|10767|10764|10766", "BR"},
		"séries turcas":       {"10763|10767|10764", "TR"},
		"novelas brasileiras": {"10763|10767|10764", "BR"},
		"novelas":             {"10763|10767|10764", "BR|MX|TR|CO|AR|PT"},
		"reality shows":       {"10763|10767|10766", ""},
	} {
		ask(t, c, s+" de 2020") // the year: none of them was asked before
		if q = f.last("/discover/tv"); q.Get("without_genres") != want[0] || q.Get("with_origin_country") != want[1] {
			t.Errorf("%q asked = %v; want %q", s, q, want)
		}
	}
}

// TMDB refuses for a moment: what it did not say is not taken for the answer of the day.
func TestWishedRefused(t *testing.T) {
	c, f := newWishTMDB(t)
	w, _ := phrase.Parse("terror dos anos 90", time.Now())
	for _, refused := range []bool{true, false} {
		f.mu.Lock()
		f.fail = refused
		f.mu.Unlock()
		if a, err := c.Wished(context.Background(), "", w, false); (err != nil) != refused || (len(a.Titles) == 0) != refused {
			t.Errorf("refused %v = %v, %v", refused, a.Titles, err)
		}
	}
}

// Who asks waits little, but the titles are looked up to the end: the next
// question, a moment later, finds all of them.
func TestWishedLate(t *testing.T) {
	c, f := newWishTMDB(t)
	f.slow = 60 * time.Millisecond
	w, _ := phrase.Parse("terror dos anos 90", time.Now())
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if a, err := c.Wished(ctx, "", w, false); !errors.Is(err, context.DeadlineExceeded) || len(a.Titles) != 0 {
		t.Fatalf("in a hurry = %v, %v", a.Titles, err)
	}
	time.Sleep(300 * time.Millisecond)
	ctx, cancel = context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if a, err := c.Wished(ctx, "", w, false); err != nil || len(a.Titles) != 3 {
		t.Fatalf("the second time = %v, %v", a.Titles, err)
	}
}

func TestWishedPeople(t *testing.T) {
	c, _ := newWishTMDB(t)
	// Best known first, small parts after; no interviews, no talk shows, nothing they only wrote.
	const all = "Narcos, Tropa de Elite, Marighella, Ponta"
	a, names := ask(t, c, "Wagner Moura")
	if names != all || a.Understood != "" || len(a.People) != 1 || a.People[0].Name != "Wagner Moura" || !strings.HasSuffix(a.People[0].Photo, "/w.jpg") {
		t.Fatalf("%q %q %+v", names, a.Understood, a.People)
	}
	for in, want := range map[string][2]string{
		"filmes com wagner moura":               {"Tropa de Elite, Marighella, Ponta", "Filmes com Wagner Moura"},
		"séries com wagner moura":               {"Narcos", "Séries com Wagner Moura"},
		"filmes do wagner moura de 2015 a 2020": {"Marighella, Ponta", "Filmes de 2015 a 2020 com Wagner Moura"},
		"filmes de ação com wagner moura":       {"Tropa de Elite, Ponta", "Filmes de ação com Wagner Moura"},
	} {
		if a, names := ask(t, c, in); names != want[0] || a.Understood != want[1] {
			t.Errorf("%q = %q, %q; want %q", in, names, a.Understood, want)
		}
	}
	// "Batman" is a title before being anybody's name, unless the phrase says so.
	for _, s := range []string{"batman", "filme do batman"} {
		if a, names := ask(t, c, s); names != "" || a.Understood != "" || len(a.People) != 0 {
			t.Errorf("%q = %q %+v", s, names, a)
		}
	}
}

func TestWishedAlike(t *testing.T) {
	c, _ := newWishTMDB(t)
	if a, names := ask(t, c, "filmes parecidos com matrix"); names != "Parecido" || a.Understood != "Parecidos com Matrix" {
		t.Fatalf("%q %q", names, a.Understood)
	}
	if a, names := ask(t, c, "parecidos com nada disso"); names != "" || a.Understood != "" {
		t.Fatalf("%q %q", names, a.Understood)
	}
}
