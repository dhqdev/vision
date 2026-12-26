package trailers

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

// site answers as YouTube (oEmbed) does. refused are the videos that do not
// play in other sites.
func site(t *testing.T, refused map[string]int) (*Finder, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/oembed" {
			t.Errorf("asked %s", r.URL)
		}
		if code := refused[strings.TrimPrefix(r.URL.Query().Get("url"), "https://www.youtube.com/watch?v=")]; code != 0 {
			w.WriteHeader(code)
			return
		}
		_, _ = w.Write([]byte(`{"title":"Trailer"}`))
	}))
	t.Cleanup(srv.Close)
	yt := YouTube
	YouTube = srv.URL
	t.Cleanup(func() { YouTube = yt })
	return New(srv.Client()), &calls
}

func names(list []Trailer) string {
	var out []string
	for _, v := range list {
		out = append(out, v.ID)
	}
	return strings.Join(out, " ")
}

func TestFindOrdersAndChecks(t *testing.T) {
	f, calls := site(t, map[string]int{"gonegonegon": 404, "elsewhereno": 401})
	known := []Trailer{
		{ID: "english1111", Language: "en"}, {ID: "gonegonegon", Language: "pt"}, {ID: "portugues11", Language: "pt"}, {ID: "elsewhereno", Language: "en"},
		{ID: "english1111"}, {ID: "x"}, {ID: "../../etc/pw"},
	}
	const want = "portugues11 english1111"
	got := f.Find(context.Background(), known)
	if names(got) != want || got[0].Language != "pt" {
		t.Fatalf("found %+v, want %s", got, want)
	}
	if n := calls.Load(); n != 4 {
		t.Errorf("asked %d times", n)
	}
	if names(f.Find(context.Background(), known)) != want || calls.Load() != 4 {
		t.Errorf("asked again (%d calls)", calls.Load())
	}
}

func TestFindWithoutAnswers(t *testing.T) {
	// YouTube with a problem of its own: the video still goes, and is asked again later.
	f, calls := site(t, map[string]int{"portugues11": 500})
	known := []Trailer{{ID: "portugues11", Language: "pt"}}
	for range 2 {
		if got := f.Find(context.Background(), known); names(got) != "portugues11" {
			t.Fatalf("found %+v", got)
		}
	}
	if calls.Load() != 2 {
		t.Errorf("asked %d times", calls.Load())
	}
	if got := f.Find(context.Background(), nil); got == nil || len(got) != 0 {
		t.Errorf("found %+v", got)
	}
}
