package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/tmdb"
)

// TestSearchInPlainWords: "filmes de terror dos anos 90" brings those movies
// and says back what it understood; a name brings the person and their titles;
// and the phrase is offered while it is typed.
func TestSearchInPlainWords(t *testing.T) {
	var asked url.Values
	slow := make(chan struct{})
	site := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		title := func(id int, kind, name string, genre int) map[string]any {
			return map[string]any{"id": id, "media_type": kind, "title": name, "poster_path": "/p.jpg", "release_date": "1996-12-20", "vote_count": 5000 - id, "vote_average": 7, "genre_ids": []int{genre}}
		}
		var out any = map[string]any{"results": []any{}}
		var id int
		q := r.URL.Query()
		switch {
		case strings.HasSuffix(r.URL.Path, "/external_ids"):
			_, _ = fmt.Sscanf(r.URL.Path, "/movie/%d/external_ids", &id)
			out = map[string]any{"imdb_id": fmt.Sprintf("tt%07d", id)}
		case r.URL.Path == "/discover/movie" && q.Get("primary_release_date.gte") == "1980-01-01":
			<-slow
			if q.Get("page") == "1" {
				out = map[string]any{"results": []any{title(13, "", "O Iluminado", 27)}}
			}
		case r.URL.Path == "/discover/movie" && q.Get("page") == "1":
			asked = q
			out = map[string]any{"results": []any{title(11, "", "Pânico", 27), title(12, "", "A Bruxa de Blair", 27)}}
		case r.URL.Path == "/search/multi" && strings.EqualFold(q.Get("query"), "wagner moura"):
			out = map[string]any{"results": []any{map[string]any{"id": 52583, "media_type": "person", "name": "Wagner Moura", "popularity": 9, "profile_path": "/w.jpg"}}}
		case r.URL.Path == "/person/52583/combined_credits":
			out = map[string]any{"cast": []any{title(31, "movie", "Tropa de Elite", 28)}, "crew": []any{}}
		}
		_ = json.NewEncoder(w).Encode(out)
	}))
	defer site.Close()
	base := tmdb.Base
	tmdb.Base = site.URL + "/"
	defer func() { tmdb.Base = base }()

	addon := fakeAddon(t)
	api := newTestAPI(t, []string{addon.URL + "/manifest.json"}, true, func(d *Deps) { d.TMDB = tmdb.New(site.Client(), []string{"k"}) })
	var user tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "casa@example.com", "password": "senha-forte-123", "name": "Casa"}, 201, &user)
	search := func(q string) (names, understood, people string) {
		var r struct {
			Merged     []stremio.MetaPreview `json:"merged"`
			Understood string                `json:"understood"`
			People     []tmdb.FoundPerson    `json:"people"`
		}
		api.do("GET", "/api/search?save=false&q="+url.QueryEscape(q), user.AccessToken, nil, 200, &r)
		if r.People == nil {
			t.Errorf("%q: people is null", q)
		}
		var n, p []string
		for _, m := range r.Merged {
			n = append(n, m.Name)
		}
		for _, x := range r.People {
			p = append(p, x.Name)
		}
		return strings.Join(n, "|"), r.Understood, strings.Join(p, "|")
	}
	names, understood, people := search("filme de terror dos anos 90")
	if names != "Pânico|A Bruxa de Blair" || understood != "Filmes de terror dos anos 90" || people != "" {
		t.Errorf("phrase = %q, %q, %q", names, understood, people)
	}
	if asked.Get("with_genres") != "27" || asked.Get("primary_release_date.gte") != "1990-01-01" || asked.Get("primary_release_date.lte") != "1999-12-31" {
		t.Errorf("asked TMDB for %v", asked)
	}
	if names, understood, people = search("filmes com wagner moura"); names != "Tropa de Elite" || understood != "Filmes com Wagner Moura" || people != "Wagner Moura" {
		t.Errorf("with someone = %q, %q, %q", names, understood, people)
	}
	if names, understood, people = search("wagner moura"); names != "Tropa de Elite" || understood != "" || people != "Wagner Moura" {
		t.Errorf("just a name = %q, %q, %q", names, understood, people)
	}

	// The answer is still on its way: say so, instead of passing the names off as it.
	quick := func(q string) (n int, understood string, late bool, pending int) {
		var r struct {
			Merged     []stremio.MetaPreview `json:"merged"`
			Understood string                `json:"understood"`
			Late       bool                  `json:"late"`
			Pending    int                   `json:"pending"`
		}
		api.do("GET", "/api/search?save=false&quick=true&q="+url.QueryEscape(q), user.AccessToken, nil, 200, &r)
		return len(r.Merged), r.Understood, r.Late, r.Pending
	}
	if _, understood, late, pending := quick("filmes de terror dos anos 80"); understood != "" || !late || pending == 0 {
		t.Errorf("late = %q, %v, %d", understood, late, pending)
	}
	close(slow)
	if n, understood, late, _ := quick("filmes de terror dos anos 80"); n != 1 || understood != "Filmes de terror dos anos 80" || late {
		t.Errorf("ready = %d, %q, %v", n, understood, late)
	}

	phrases := func(profile string) string {
		var r struct {
			Phrases []string `json:"phrases"`
		}
		api.doAs(profile, "GET", "/api/search/suggest?q="+url.QueryEscape("filmes de terr"), user.AccessToken, nil, 200, &r)
		if r.Phrases == nil {
			t.Error("phrases is null")
		}
		return strings.Join(r.Phrases, "|")
	}
	if got := phrases(user.User.ID); !strings.HasPrefix(got, "Filmes de terror|") {
		t.Errorf("phrases = %q", got)
	}
	ideas := func(profile string) []string {
		var r struct {
			Ideas []string `json:"ideas"`
		}
		api.doAs(profile, "GET", "/api/search/ideas", user.AccessToken, nil, 200, &r)
		return r.Ideas
	}
	if got := ideas(user.User.ID); len(got) != 5 {
		t.Errorf("ideas = %q", got)
	}
	// A kids profile is not offered them.
	var kid struct {
		Profile profileOut `json:"profile"`
	}
	api.do("POST", "/api/profiles", user.AccessToken, map[string]any{"name": "Bia", "kids": true, "maxAge": 12, "pin": "4321"}, 201, &kid)
	if got := phrases(kid.Profile.ID); got != "" {
		t.Errorf("kids phrases = %q", got)
	}
	if got := ideas(kid.Profile.ID); len(got) != 5 || slices.ContainsFunc(got, func(s string) bool { return strings.Contains(s, "terror") || strings.HasPrefix(s, "Parecidos") }) {
		t.Errorf("kids ideas = %q", got)
	}
}
