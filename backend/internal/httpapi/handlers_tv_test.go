package httpapi

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

func TestTVCategories(t *testing.T) {
	cases := []struct {
		name   string
		genres []string
		want   string
	}{
		{"Globo SP HD", nil, "abertos"},
		{"SBT", nil, "abertos"},
		{"Band News", nil, "noticias"},
		{"Band Sports", nil, "esportes"},
		{"SporTV 2", nil, "esportes"},
		{"GloboNews", nil, "noticias"},
		{"Telecine Action", nil, "filmes"},
		{"TNT", nil, "filmes"},
		{"TNT Séries", nil, "series"},
		{"Cartoon Network", nil, "infantil"},
		{"Discovery Kids", nil, "infantil"},
		{"Discovery Channel", nil, "documentarios"},
		{"E!", nil, "variedades"},
		{"Pluto TV Crime", []string{"Drama"}, "series"},
		{"Canal Qualquer", []string{"News"}, "noticias"},
		{"Canal Qualquer", nil, "outros"},
	}
	for _, c := range cases {
		if got := categoryOf(c.name, c.genres); got != c.want {
			t.Errorf("categoryOf(%q, %v) = %q, want %q", c.name, c.genres, got, c.want)
		}
	}
}

func TestCleanChannelName(t *testing.T) {
	cases := map[string]string{
		"📺 CNN Brasil (1080p) [Not 24/7]": "CNN Brasil",
		"ISTV (Brazil) (720p)":            "ISTV",
		"Globo SP":                        "Globo SP",
		"⚽ ESPN 2":                        "ESPN 2",
	}
	for in, want := range cases {
		if got := cleanChannelName(in); got != want {
			t.Errorf("clean(%q) = %q, want %q", in, got, want)
		}
	}
}

// tvAPI is an API whose only add-on is the channels by country, over a fake
// list: 2 Brazilian channels (one only on YouTube), 1 Portuguese, 60 American.
func tvAPI(t *testing.T) (*testAPI, string) {
	t.Helper()
	entry := func(id, name, country, sources string) string {
		return fmt.Sprintf(`{"nanoid":%q,"name":%q,"sources":{%s},"languages":[],"country":%q,"isGeoBlocked":false}`, id, name, sources, country)
	}
	all := []string{
		entry("canal-um", "Canal Um", "br", `"streams":["https://a.example/1.m3u8"],"youtube":["https://www.youtube-nocookie.com/embed/abcdefghijk"]`),
		entry("tv-justica", "TV Justiça", "br", `"youtube":["https://www.youtube-nocookie.com/embed/kjihgfedcba"]`),
		entry("rtp-mundo", "RTP Mundo", "pt", `"streams":["https://a.example/2.m3u8"]`),
	}
	for i := range 60 {
		all = append(all, entry(fmt.Sprintf("channel-%02d", i), fmt.Sprintf("Channel %02d", i), "us", `"streams":["https://b.example/x.m3u8"]`))
	}
	src := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasSuffix(r.URL.Path, "/all.json") {
			http.NotFound(w, r)
			return
		}
		io.WriteString(w, "["+strings.Join(all, ",")+"]")
	}))
	t.Cleanup(src.Close)
	world := worldtv.New(src.URL, src.URL, src.Client(), slog.New(slog.DiscardHandler))
	if err := world.Refresh(t.Context()); err != nil {
		t.Fatal(err)
	}
	api := newTestAPI(t, []string{worldtv.URL}, true, func(d *Deps) {
		d.World = world
		d.Client = stremio.NewClient(&http.Client{Transport: world.Transport(nil)}, cache.New[[]byte](100), d.Config.AddonTimeout)
		d.Addons = addons.NewService(d.Store, d.Client, d.Config.DefaultAddons, nil, d.Log)
		d.Agg = aggregator.New(d.Client, d.Config.AddonTimeout, d.Log)
	})
	var a auth.TokenPair
	api.do("POST", "/api/auth/register", "", map[string]any{"email": "tv@example.com", "password": "Senha-forte-123"}, 201, &a)
	return api, a.AccessToken
}

type tvAnswer struct {
	Categories []struct {
		ID, Name string
		Count    int
		Channels []tvChannel
	}
	Countries []worldtv.Country
	Total     int
}

func TestChannelsByCountry(t *testing.T) {
	api, tok := tvAPI(t)
	profile := ""
	ask := func(query string) tvAnswer {
		var a tvAnswer
		api.doAs(profile, "GET", "/api/tv/channels"+query, tok, nil, 200, &a)
		return a
	}
	countries := func(a tvAnswer) string { return strings.Trim(fmt.Sprint(a.Countries), "[]") }

	// Without YouTube (an old TV), the channel that is only there stays out.
	a := ask("")
	if got := countries(a); got != "{br Brasil 1} {pt Portugal 1} {us Estados Unidos 60}" || a.Total != 1 {
		t.Errorf("countries = %s, total %d", got, a.Total)
	}
	a = ask("?youtube=1")
	if got := countries(a); !strings.HasPrefix(got, "{br Brasil 2}") || a.Total != 2 {
		t.Errorf("with YouTube: countries = %s, total %d", got, a.Total)
	}

	a = ask("?country=BR&youtube=1")
	if len(a.Categories) != 1 || a.Categories[0].Name != "Brasil" || a.Categories[0].Count != 2 || a.Categories[0].Channels[1].ID != "mundo:br:yt:tv-justica" {
		t.Fatalf("Brazil = %+v", a)
	}
	a = ask("?country=us&skip=50&limit=40")
	if g := a.Categories[0]; g.Count != 60 || len(g.Channels) != 10 || g.Channels[0].Name != "Channel 50" || g.Channels[0].Description != "Estados Unidos" {
		t.Errorf("second page = %d of %d", len(g.Channels), g.Count)
	}
	if a = ask("?country=zz"); len(a.Categories) != 0 {
		t.Errorf("unknown country = %+v", a)
	}

	// Its sources: the ones that play in our player first, YouTube as a reserve.
	var s struct {
		Streams     []StreamItem
		Recommended *StreamItem
	}
	api.do("GET", "/api/streams/tv/mundo:br:canal-um?section=tv&name=Canal+Um", tok, nil, 200, &s)
	if len(s.Streams) != 2 || s.Streams[0].Playback.Kind != "hls" || s.Streams[1].Playback.Kind != "youtube" || s.Recommended == nil || s.Recommended.Playback.Kind != "hls" {
		t.Errorf("sources = %+v", s.Streams)
	}

	// Channels cannot be checked for age: a kids profile does not see them.
	var kid struct {
		Profile profileOut `json:"profile"`
	}
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Bia", "kids": true, "maxAge": 12, "pin": "4321"}, 201, &kid)
	profile = kid.Profile.ID
	if a = ask("?country=br"); len(a.Categories) != 0 || len(ask("").Countries) != 0 {
		t.Errorf("kids = %+v", a)
	}
}
