package httpapi

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/dhqdev/vision/backend/internal/tmdb"
	"github.com/dhqdev/vision/backend/internal/trailers"
)

// TestTrailers: the Portuguese trailers of TMDB first, in the voice the
// profile watches, then the file and what the page already knew; the file
// also plays through this server.
func TestTrailers(t *testing.T) {
	var site *httptest.Server
	site = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/find/tt0133093":
			_, _ = w.Write([]byte(`{"movie_results":[{"id":603,"title":"Matrix"}],"tv_results":[]}`))
		case "/movie/603":
			_, _ = w.Write([]byte(`{"title":"Matrix","imdb_id":"tt0133093","videos":{"results":[
				{"key":"english1111","name":"Official Trailer","site":"YouTube","type":"Trailer","iso_639_1":"en","official":true},
				{"key":"legendado11","name":"Trailer Oficial Legendado","site":"YouTube","type":"Trailer","iso_639_1":"pt","official":true},
				{"key":"dublado1111","name":"Trailer Dublado","site":"YouTube","type":"Trailer","iso_639_1":"pt"},
				{"key":"bastidores1","name":"Bastidores","site":"YouTube","type":"Featurette","iso_639_1":"pt"}]}}`))
		case "/oembed":
			if strings.HasSuffix(r.URL.Query().Get("url"), "=saiudoar111") {
				w.WriteHeader(http.StatusNotFound)
			}
		case "/imdb":
			_, _ = w.Write([]byte(`{"data":{"title":{"latestTrailer":{"runtime":{"value":90},"playbackURLs":[{"videoDefinition":"DEF_720p","videoMimeType":"MP4","url":"https://videos.example/720.mp4"}]}}}}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer site.Close()
	base, yt, imdb := tmdb.Base, trailers.YouTube, trailers.IMDb
	tmdb.Base, trailers.YouTube, trailers.IMDb = site.URL+"/", site.URL, site.URL+"/imdb"
	defer func() { tmdb.Base, trailers.YouTube, trailers.IMDb = base, yt, imdb }()

	api := newTestAPI(t, nil, true, func(d *Deps) {
		d.TMDB, d.Trailers = tmdb.New(site.Client(), []string{"k"}), trailers.New(site.Client())
	})
	var user tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "casa@example.com", "password": "senha-forte-123", "name": "Casa"}, 201, &user)
	tok := user.AccessToken
	ask := func(path string) (string, []trailers.Trailer) {
		var r struct {
			Trailers []trailers.Trailer `json:"trailers"`
		}
		api.do("GET", path, tok, nil, 200, &r)
		var out []string
		for _, v := range r.Trailers {
			out = append(out, v.ID+v.URL)
		}
		return strings.Join(out, " "), r.Trailers
	}
	api.do("GET", "/api/trailers/movie/tt0133093", "", nil, 401, nil)
	got, list := ask("/api/trailers/movie/tt0133093?youtube=saiudoar111,doaddon1111")
	if want := "dublado1111 legendado11 https://videos.example/720.mp4 english1111 doaddon1111"; got != want {
		t.Fatalf("trailers = %s\nwant       %s", got, want)
	}
	relay, err := url.Parse(list[2].Relay)
	if err != nil || relay.Path != "/api/stream/proxy" || relay.Query().Get("u") != "https://videos.example/720.mp4" || relay.Query().Get("sig") == "" {
		t.Errorf("relay = %q", list[2].Relay)
	}
	// Who watches with subtitles gets that one first.
	api.do("PATCH", "/api/settings", tok, map[string]string{"audioLanguage": "original"}, 200, nil)
	if got, _ := ask("/api/trailers/movie/tt0133093"); !strings.HasPrefix(got, "legendado11 dublado1111 ") {
		t.Errorf("with subtitles = %s", got)
	}
	// Nothing on TMDB, or not a movie nor a series: what the page knew, or an empty list.
	if got, _ := ask("/api/trailers/series/kitsu:7442?youtube=doaddon1111"); got != "doaddon1111" {
		t.Errorf("unknown title = %q", got)
	}
	if got, list := ask("/api/trailers/tv/canal"); got != "" || list == nil {
		t.Errorf("channel = %q (%v)", got, list)
	}
}
