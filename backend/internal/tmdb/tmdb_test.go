package tmdb

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
)

// fake TMDB: "bad" keys are refused (401), "good" answers.
func fakeTMDB(t *testing.T) (*httptest.Server, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("api_key") != "good" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/find/tt0133093":
			_, _ = w.Write([]byte(`{"movie_results":[{"id":603,"title":"Matrix"}],"tv_results":[]}`))
		case "/find/tt0903747":
			_, _ = w.Write([]byte(`{"movie_results":[],"tv_results":[{"id":1396,"name":"Breaking Bad: A Química do Mal"}]}`))
		case "/find/tt0000001":
			_, _ = w.Write([]byte(`{"movie_results":[],"tv_results":[]}`))
		case "/movie/603":
			if r.URL.Query().Get("language") != "pt-BR" {
				t.Errorf("language = %q", r.URL.Query().Get("language"))
			}
			_, _ = w.Write([]byte(`{"title":"Matrix","original_title":"The Matrix","overview":"Um hacker descobre a verdade.",
				"runtime":136,"vote_average":8.216,"vote_count":26000,"release_date":"1999-03-31","genres":[{"name":"Ação"}],
				"poster_path":"/p.jpg","backdrop_path":"/b.jpg","imdb_id":"tt0133093",
				"original_language":"en","spoken_languages":[{"iso_639_1":"en"},{"iso_639_1":"en"},{"iso_639_1":"zh"}],
				"budget":63000000,"revenue":463517383,"status":"Released",
				"belongs_to_collection":{"id":2344,"name":"Matrix: Coleção","poster_path":"/c.jpg","backdrop_path":"/cb.jpg"},
				"production_companies":[{"name":"Warner Bros.","logo_path":"/wb.png","origin_country":"US"},{"name":"Village Roadshow","logo_path":null}],
				"credits":{"cast":[{"id":1,"name":"Keanu Reeves","character":"Neo","profile_path":"/k.jpg"}],
				           "crew":[{"id":2,"name":"Lana Wachowski","job":"Director"}]},
				"release_dates":{"results":[{"iso_3166_1":"US","release_dates":[{"certification":"R"}]},
				                            {"iso_3166_1":"BR","release_dates":[{"certification":"12"}]}]},
				"videos":{"results":[{"key":"en1","site":"YouTube","type":"Trailer","iso_639_1":"en"},
				                     {"key":"pt1","site":"YouTube","type":"Trailer","iso_639_1":"pt"}]},
				"images":{"logos":[{"file_path":"/logo-en.png","iso_639_1":"en","vote_average":5},
				                   {"file_path":"/logo-pt.png","iso_639_1":"pt","vote_average":1}],
				          "backdrops":[{"file_path":"/fundo.jpg","iso_639_1":null,"vote_average":9},{"file_path":"/com-nome.jpg","iso_639_1":"en","vote_average":8},
				                       {"file_path":"/cena-1.jpg","iso_639_1":null,"vote_average":3},{"file_path":"/cena-2.jpg","iso_639_1":null,"vote_average":7}],
				          "posters":[{"file_path":"/poster-pt.jpg","iso_639_1":"pt","vote_average":3},
				                     {"file_path":"/poster-clean.jpg","iso_639_1":null,"vote_average":2}]},
				"watch/providers":{"results":{"BR":{"link":"https://example.org/w","flatrate":[{"provider_name":"Max","logo_path":"/max.png"}]}}}}`))
		case "/search/multi":
			if q := r.URL.Query(); q.Get("query") != "Matrix" || q.Get("include_adult") != "false" {
				t.Errorf("search query = %v", q)
			} else if q.Get("language") == "en-US" {
				_, _ = w.Write([]byte(`{"results":[{"id":603,"media_type":"movie","title":"The Matrix"}]}`))
				return
			}
			_, _ = w.Write([]byte(`{"results":[
				{"id":603,"media_type":"movie","title":"Matrix","poster_path":"/p.jpg","release_date":"1999-03-31","vote_average":8.21,"genre_ids":[28]},
				{"id":604,"media_type":"movie","title":"Sem IMDb","poster_path":"/p2.jpg"},
				{"id":1,"media_type":"person","name":"Matrix da Silva","popularity":5,"known_for":[{"id":603,"media_type":"movie","title":"Matrix","poster_path":"/p.jpg"}]}]}`))
		case "/trending/all/week":
			_, _ = w.Write([]byte(`{"results":[
				{"media_type":"person","name":"Alguém","backdrop_path":"/x.jpg","poster_path":"/x.jpg"},
				{"media_type":"movie","title":"Matrix","release_date":"1999-03-31","backdrop_path":"/b.jpg","poster_path":"/p.jpg","genre_ids":[28,878,999]},
				{"media_type":"tv","name":"Breaking Bad","first_air_date":"2008-01-20","backdrop_path":"/bb.jpg","poster_path":"/bp.jpg","genre_ids":[18]},
				{"media_type":"movie","title":"Sem imagem","backdrop_path":"","poster_path":"/p.jpg"}]}`))
		case "/watch/providers/movie":
			if r.URL.Query().Get("watch_region") != "BR" {
				t.Errorf("watch_region = %q", r.URL.Query().Get("watch_region"))
			}
			_, _ = w.Write([]byte(`{"results":[{"provider_id":337,"provider_name":"Disney Plus","logo_path":"/d.png"},
				{"provider_id":9999,"provider_name":"Obscuro","logo_path":"/o.png"},{"provider_id":8,"provider_name":"Netflix","logo_path":"/n.png"}]}`))
		case "/watch/providers/tv":
			_, _ = w.Write([]byte(`{"results":[{"provider_id":307,"provider_name":"Globoplay","logo_path":"/g.png"}]}`))
		case "/discover/movie":
			if r.URL.Query().Get("with_watch_providers") != "8" || r.URL.Query().Get("page") != "2" {
				t.Errorf("discover query = %v", r.URL.Query())
			}
			_, _ = w.Write([]byte(`{"page":2,"total_pages":3,"results":[
				{"id":603,"title":"Matrix","poster_path":"/p.jpg","backdrop_path":"/b.jpg","release_date":"1999-03-31","vote_average":8.21},
				{"id":604,"title":"Sem IMDb","poster_path":"/p2.jpg"},
				{"id":605,"title":"Sem capa","poster_path":""}]}`))
		case "/movie/603/external_ids":
			_, _ = w.Write([]byte(`{"imdb_id":"tt0133093"}`))
		case "/movie/604/external_ids":
			_, _ = w.Write([]byte(`{"imdb_id":null}`))
		case "/tv/1396/season/1":
			_, _ = w.Write([]byte(`{"episodes":[{"season_number":1,"episode_number":1,"name":"Piloto","overview":"Walter...","runtime":58}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)
	old := Base
	Base = srv.URL + "/"
	t.Cleanup(func() { Base = old })
	return srv, &calls
}

func TestDetailsRotatesKeysAndMaps(t *testing.T) {
	srv, calls := fakeTMDB(t)
	c := New(srv.Client(), []string{"bad", "good"})
	d, err := c.Details(context.Background(), "movie", "tt0133093")
	if err != nil {
		t.Fatal(err)
	}
	if d.Title != "Matrix" || d.OriginalTitle != "The Matrix" || d.Year != "1999" || d.Runtime != 136 {
		t.Fatalf("basic fields: %+v", d)
	}
	if d.Certification != "12" {
		t.Errorf("certification = %q, want the Brazilian one", d.Certification)
	}
	if d.Trailer != "pt1" {
		t.Errorf("trailer = %q, want the Portuguese one", d.Trailer)
	}
	if !strings.HasSuffix(d.PosterClean, "/w780/poster-clean.jpg") || !strings.HasSuffix(d.Poster, "/poster-pt.jpg") {
		t.Fatalf("poster = %q, posterClean = %q", d.Poster, d.PosterClean)
	}
	if !strings.HasSuffix(d.Logo, "/logo-pt.png") {
		t.Errorf("logo = %q, want the Portuguese one", d.Logo)
	}
	if len(d.Cast) != 1 || d.Cast[0].Name != "Keanu Reeves" || !strings.HasPrefix(d.Cast[0].Photo, "https://image.tmdb.org/") {
		t.Errorf("cast = %+v", d.Cast)
	}
	if len(d.Providers) != 1 || d.Providers[0].Name != "Max" {
		t.Errorf("providers = %+v", d.Providers)
	}
	if d.OriginalLanguage != "en" || len(d.SpokenLanguages) != 2 || d.SpokenLanguages[1] != "zh" || d.Budget != 63000000 || d.Revenue != 463517383 {
		t.Errorf("languages/money: %+v %+v", d.SpokenLanguages, d)
	}
	if d.Collection == nil || d.Collection.Name != "Matrix: Coleção" || !strings.HasSuffix(d.Collection.Poster, "/w342/c.jpg") {
		t.Errorf("collection = %+v", d.Collection)
	}
	if d.Backdrop != img+"w1280/fundo.jpg" || strings.Join(d.Scenes, " ") != img+"w1280/cena-2.jpg "+img+"w1280/cena-1.jpg" {
		t.Errorf("backdrop = %s, scenes = %v", d.Backdrop, d.Scenes)
	}
	if len(d.Companies) != 2 || d.Companies[0].Name != "Warner Bros." || !strings.HasSuffix(d.Companies[0].Logo, "/w185/wb.png") || d.Companies[1].Logo != "" || d.Studio != "Warner Bros." {
		t.Errorf("companies = %+v (studio %q)", d.Companies, d.Studio)
	}
	if d.IMDbID != "tt0133093" || d.Type != "movie" {
		t.Errorf("ids: %+v", d)
	}
	// the good key is now preferred and everything is cached
	before := calls.Load()
	if _, err := c.Details(context.Background(), "movie", "tt0133093"); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != before {
		t.Errorf("second call hit TMDB again (%d → %d)", before, calls.Load())
	}
}

func TestSeasonAndKindMismatch(t *testing.T) {
	srv, _ := fakeTMDB(t)
	c := New(srv.Client(), []string{"good"})
	eps, err := c.Season(context.Background(), "series", "tt0903747:1:1", 1)
	if err != nil || len(eps) != 1 || eps[0].Name != "Piloto" {
		t.Fatalf("season: %v %+v", err, eps)
	}
	// an add-on that calls a series "movie": TMDB is trusted
	ref, err := c.Resolve(context.Background(), "movie", "tt0903747")
	if err != nil || !ref.Series || ref.ID != 1396 {
		t.Fatalf("resolve: %v %+v", err, ref)
	}
	if _, err := c.Details(context.Background(), "movie", "tt0000001"); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown title: %v", err)
	}
	if _, err := c.Details(context.Background(), "channel", "tt0133093"); !errors.Is(err, ErrNotFound) {
		t.Errorf("channel: %v", err)
	}
}

func TestAllKeysRefusedAndDisabled(t *testing.T) {
	srv, _ := fakeTMDB(t)
	c := New(srv.Client(), []string{"bad", "worse"})
	_, err := c.Details(context.Background(), "movie", "tt0133093")
	if err == nil || strings.Contains(err.Error(), "bad") || strings.Contains(err.Error(), "api_key") {
		t.Fatalf("err = %v (must fail without echoing the key)", err)
	}
	var nilClient *Client
	if nilClient.Enabled() {
		t.Error("nil client enabled")
	}
	if _, err := New(srv.Client(), nil).Details(context.Background(), "movie", "tt0133093"); !errors.Is(err, ErrDisabled) {
		t.Errorf("no keys: %v", err)
	}
}

func TestTrending(t *testing.T) {
	srv, calls := fakeTMDB(t)
	c := New(srv.Client(), []string{"good"})
	items, err := c.Trending(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 || items[0].Title != "Matrix" || items[0].Type != "movie" || items[0].Year != "1999" || items[0].Position != 1 ||
		len(items[0].Genres) != 2 || items[0].Genres[0] != "Ação" || items[0].Backdrop != img+"w1280/b.jpg" || items[0].Poster != img+"w780/p.jpg" {
		t.Fatalf("items[0] = %+v (%d items)", items[0], len(items))
	}
	if items[1].Type != "series" || items[1].Year != "2008" || items[1].Position != 2 {
		t.Fatalf("items[1] = %+v", items[1])
	}
	n := calls.Load()
	if _, err := c.Trending(context.Background()); err != nil || calls.Load() != n {
		t.Fatalf("second call should come from the cache (err %v)", err)
	}
}

func TestStreamingServicesAndTitles(t *testing.T) {
	srv, _ := fakeTMDB(t)
	c := New(srv.Client(), []string{"good"})
	list, err := c.StreamingServices(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// Only the featured ones, in the featured order (Netflix before Disney+).
	if len(list) != 3 || list[0].Name != "Netflix" || list[1].ID != 337 || list[2].Name != "Globoplay" || !strings.HasSuffix(list[0].Logo, "/w300/n.png") {
		t.Fatalf("services = %+v", list)
	}
	page, err := c.ProviderTitles(context.Background(), 8, "movie", 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Items) != 1 || !page.HasMore {
		t.Fatalf("page = %+v", page)
	}
	m := page.Items[0]
	if m.ID != "tt0133093" || m.Type != "movie" || m.Name != "Matrix" || m.ReleaseInfo != "1999" || m.Rating != 8.2 || !strings.HasSuffix(m.Poster, "/w342/p.jpg") {
		t.Fatalf("item = %+v", m)
	}
}

func TestSearch(t *testing.T) {
	srv, _ := fakeTMDB(t)
	defer srv.Close()
	old := Base
	Base = srv.URL + "/"
	defer func() { Base = old }()
	c := New(srv.Client(), []string{"good"})
	names, people, err := c.Search(context.Background(), "Matrix")
	if err != nil || len(names) != 1 || names[0].ID != "tt0133093" || names[0].Type != "movie" || names[0].ReleaseInfo != "1999" || len(names[0].Genres) != 1 || !slices.Equal(names[0].Names, []string{"Matrix", "The Matrix"}) || names[0].TMDBID != 603 {
		t.Fatalf("names = %+v, %v", names, err)
	}
	if len(people) != 1 || people[0].Name != "Matrix" {
		t.Fatalf("people = %+v", people)
	}
}
