package aggregator

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func inst(id, name string, cats ...stremio.Catalog) addons.Installed {
	return addons.Installed{Key: id, Manifest: &stremio.Manifest{ID: id, Name: name, Catalogs: cats}}
}

func cat(typ, id, name string) stremio.Catalog { return stremio.Catalog{Type: typ, ID: id, Name: name} }

func TestSectionOf(t *testing.T) {
	cases := []struct {
		a    addons.Installed
		c    stremio.Catalog
		want string
	}{
		{inst("com.linvo.cinemeta", "Cinemeta"), cat("movie", "top", "Popular"), SectionMovies},
		{inst("com.linvo.cinemeta", "Cinemeta"), cat("series", "top", "Popular"), SectionSeries},
		{inst("org.stremio.kitsu", "Anime Kitsu"), cat("series", "kitsu-anime-trending", "Trending"), SectionAnime},
		{inst("x", "Catalogs"), cat("anime", "a", "Top"), SectionAnime},
		{inst("pluto", "Pluto TV"), cat("tv", "pluto", "Canais"), SectionTV},
		{inst("guirepo", "GuiRepo"), cat("channel", "c", "Canais"), SectionTV},
		{inst("sports", "Sports"), cat("events", "e", "Ao vivo"), SectionTV},
		{inst("radios", "Radios"), cat("music", "shout", "Top"), sectionAudio},
		{inst("x", "Something"), cat("tv", "r", "Rádios do Brasil"), sectionAudio},
		{inst("com.youtube", "YouTube"), cat("channel", "yt", "Canais"), SectionOther},
		{inst("x", "Other"), cat("collections", "p", "Coleções"), SectionOther},
	}
	for _, tc := range cases {
		if got := SectionOf(tc.a, tc.c); got != tc.want {
			t.Errorf("%s/%s %s = %q, want %q", tc.a.Manifest.Name, tc.c.Type, tc.c.Name, got, tc.want)
		}
	}
	forced := inst("pluto", "Pluto TV")
	forced.Section = SectionMovies
	if got := SectionOf(forced, cat("tv", "pluto", "Canais")); got != SectionMovies {
		t.Errorf("forced section ignored: %q", got)
	}
}

func TestSectionsAndFilters(t *testing.T) {
	list := []addons.Installed{
		inst("cinemeta", "Cinemeta", cat("movie", "top", "Popular"), cat("series", "top", "Popular")),
		inst("kitsu", "Kitsu", cat("anime", "t", "Trending")),
		inst("pluto", "Pluto", cat("tv", "p", "Canais"), cat("tv", "q", "Esportes")),
		// Radio left the app: its catalogs are counted nowhere and listed nowhere.
		inst("radios", "Radios", cat("music", "shout", "Top"), cat("tv", "r", "Rádios do Brasil")),
	}
	secs := Sections(list)
	var ids []string
	for _, s := range secs {
		ids = append(ids, s.ID)
	}
	if strings.Join(ids, ",") != "movie,series,anime,tv" {
		t.Fatalf("sections = %v", ids)
	}
	if secs[3].Catalogs != 2 || secs[3].Addons != 1 || !secs[3].Live {
		t.Errorf("tv section = %+v", secs[3])
	}
	if n := len(Catalogs(list, "", "home")); n != 3 {
		t.Errorf("home catalogs = %d, want 3 (no TV)", n)
	}
	if n := len(Catalogs(list, "", SectionTV)); n != 2 {
		t.Errorf("tv catalogs = %d", n)
	}
	if n := len(Catalogs(list, "", "")); n != 5 {
		t.Errorf("all catalogs = %d, want 5 (no radio)", n)
	}
	if n := len(Catalogs(list, "", sectionAudio)); n != 0 {
		t.Errorf("audio catalogs = %d, want 0", n)
	}
	first := FirstCatalogs(list, SectionTV, 1)
	if len(first) != 1 || len(first[0].Manifest.Catalogs) != 1 || first[0].Manifest.Catalogs[0].ID != "p" {
		t.Errorf("first catalogs = %+v", first)
	}
	if len(list[2].Manifest.Catalogs) != 2 {
		t.Error("FirstCatalogs changed the list given")
	}
}

func TestChannelSimilarity(t *testing.T) {
	cases := []struct {
		a, b string
		min  float64
		max  float64
	}{
		{"Globo", "GLOBO", 1, 1},
		{"TV Globo HD", "tv globo", 0.75, 1},
		{"ESPN 2", "ESPN2", 0.9, 1},
		{"CNN Brasil", "CNN Brasil (720p)", 0.75, 1},
		{"Globo", "Band", 0, 0.5},
		{"SporTV", "SporTV 2", 0.75, 1},
	}
	for _, tc := range cases {
		got := ChannelSimilarity(tc.a, tc.b)
		if got < tc.min || got > tc.max {
			t.Errorf("similarity(%q, %q) = %.2f, want [%.2f, %.2f]", tc.a, tc.b, got, tc.min, tc.max)
		}
	}
}

// The board answers by its deadline: slow catalogs come back pending, and the
// next request serves them from the cache.
func TestBoardDeadlineMarksPending(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "/slow") {
			select {
			case <-release:
			case <-time.After(5 * time.Second):
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"metas":[{"id":"tt1","type":"movie","name":"Um"}]}`)
	}))
	defer srv.Close()
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	client := stremio.NewClient(srv.Client(), cache.New[[]byte](100), 10*time.Second)
	g := New(client, 10*time.Second, slog.New(slog.NewTextHandler(io.Discard, nil)))
	g.BoardTimeout = 300 * time.Millisecond
	a := inst("a", "A", cat("movie", "fast", "Rápido"), cat("movie", "slow", "Lento"))
	a.TransportURL = srv.URL + "/manifest.json"
	list := []addons.Installed{a}

	start := time.Now()
	rows := g.Board(context.Background(), list, "", "", 20)
	if el := time.Since(start); el > 2*time.Second {
		t.Fatalf("board took %v despite the deadline", el)
	}
	if len(rows) != 2 {
		t.Fatalf("rows = %d", len(rows))
	}
	byID := map[string]CatalogRow{}
	for _, r := range rows {
		byID[r.ID] = r
	}
	if byID["fast"].Pending || len(byID["fast"].Items) != 1 {
		t.Errorf("fast row = %+v", byID["fast"])
	}
	if !byID["slow"].Pending {
		t.Errorf("slow row not pending: %+v", byID["slow"])
	}
	close(release)
	// the slow catalog finishes in the background and lands in the cache
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		rows = g.Board(context.Background(), list, "", "", 20)
		ok := true
		for _, r := range rows {
			ok = ok && !r.Pending && len(r.Items) == 1
		}
		if ok {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Fatalf("slow row never came from the cache: %+v", rows)
}
