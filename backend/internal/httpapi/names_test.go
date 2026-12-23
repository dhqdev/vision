package httpapi

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/tmdb"
)

func TestTitleNamesInPortuguese(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Query().Get("language") != "pt-BR" {
			t.Errorf("asked in %q", r.URL.Query().Get("language"))
		}
		body := `{"movie_results":[],"tv_results":[]}`
		switch strings.TrimPrefix(r.URL.Path, "/find/") {
		case "tt4276820":
			body = `{"movie_results":[{"id":1,"title":"Fome de Poder"}],"tv_results":[]}`
		case "tt0000009": // no Portuguese title
			body = `{"movie_results":[{"id":2,"title":"千と千尋の神隠し"}],"tv_results":[]}`
		}
		_, _ = w.Write([]byte(body))
	}))
	defer srv.Close()
	old := tmdb.Base
	tmdb.Base = srv.URL + "/"
	defer func() { tmdb.Base = old }()
	st, err := store.Open(filepath.Join(t.TempDir(), "vision.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	list := func() []stremio.MetaPreview {
		return []stremio.MetaPreview{
			{Type: "movie", ID: "tt4276820", Name: "The Founder"}, {Type: "movie", ID: "tt0000009", Name: "Spirited Away"},
			{Type: "movie", ID: "tt0000010", Name: "Unknown"}, {Type: "series", ID: "kitsu:1", Name: "Anime"}, {Type: "tv", ID: "tt4276820", Name: "Canal"},
		}
	}
	names := func(n *titleNames) string {
		var out []string
		for _, m := range n.items(list()) {
			out = append(out, m.Name)
		}
		return strings.Join(out, "|")
	}
	want := "Fome de Poder|Spirited Away|Unknown|Anime|Canal"
	n := newTitleNames(Deps{TMDB: tmdb.New(srv.Client(), []string{"k"}), Store: st})
	if got := names(n); got != "The Founder|Spirited Away|Unknown|Anime|Canal" {
		t.Fatalf("first time = %s", got) // never waits for TMDB
	}
	var wg sync.WaitGroup
	for range 4 { // many screens at once ask only once per title
		wg.Add(1)
		go func() { defer wg.Done(); names(n) }()
	}
	wg.Wait()
	saved := func() int {
		l, err := st.TitleNames(context.Background(), time.Unix(0, 0), time.Unix(0, 0))
		if err != nil {
			t.Fatal(err)
		}
		return len(l)
	}
	for i := 0; saved() < 3 && i < 200; i++ {
		time.Sleep(10 * time.Millisecond)
	}
	if got := names(n); got != want {
		t.Fatalf("learned = %s", got)
	}
	if c := calls.Load(); c != 3 {
		t.Fatalf("%d requests to TMDB, want 3", c)
	}
	// After a restart the names are already there, without asking again.
	n = newTitleNames(Deps{TMDB: tmdb.New(srv.Client(), []string{"k"}), Store: st})
	if got := names(n); got != want || calls.Load() != 3 {
		t.Fatalf("after a restart = %s (%d requests)", got, calls.Load())
	}
	// Without TMDB nothing changes.
	if got := names(newTitleNames(Deps{Store: st})); !strings.HasPrefix(got, "The Founder|") {
		t.Fatalf("no TMDB = %s", got)
	}
}
