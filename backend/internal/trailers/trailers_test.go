package trailers

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// sites answers as YouTube (oEmbed) and IMDb do. refused are the videos that
// do not play in other sites; down turns IMDb off.
func sites(t *testing.T, refused map[string]int, answer string) (*Finder, *atomic.Int32) {
	t.Helper()
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path == "/oembed" {
			id := strings.TrimPrefix(r.URL.Query().Get("url"), "https://www.youtube.com/watch?v=")
			if code := refused[id]; code != 0 {
				w.WriteHeader(code)
				return
			}
			_, _ = w.Write([]byte(`{"title":"Trailer"}`))
			return
		}
		var q struct {
			Query     string            `json:"query"`
			Variables map[string]string `json:"variables"`
		}
		if err := json.NewDecoder(r.Body).Decode(&q); err != nil || q.Variables["id"] != "tt0133093" || !strings.Contains(q.Query, "latestTrailer") {
			t.Errorf("asked %+v (%v)", q, err)
		}
		if answer == "" {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		_, _ = w.Write([]byte(answer))
	}))
	t.Cleanup(srv.Close)
	yt, imdb := YouTube, IMDb
	YouTube, IMDb = srv.URL, srv.URL+"/graphql"
	t.Cleanup(func() { YouTube, IMDb = yt, imdb })
	return New(srv.Client()), &calls
}

func names(list []Trailer) string {
	var out []string
	for _, v := range list {
		if v.Kind == KindFile {
			out = append(out, v.URL)
		} else {
			out = append(out, v.ID)
		}
	}
	return strings.Join(out, " ")
}

func files(expires int64) string {
	one := func(def, mime, name string) string {
		return fmt.Sprintf(`{"videoDefinition":%q,"videoMimeType":%q,"url":"https://videos.example/%s?Expires=%d&Signature=x"}`, def, mime, name, expires)
	}
	return `{"data":{"title":{"latestTrailer":{"runtime":{"value":147},"playbackURLs":[` + strings.Join([]string{
		one("DEF_AUTO", "M3U8", "todas.m3u8"), one("DEF_1080p", "MP4", "1080.mp4"), one("DEF_720p", "MP4", "720.mp4"), one("DEF_480p", "MP4", "480.mp4"),
	}, ",") + `]}}}}`
}

func TestFindOrdersAndChecks(t *testing.T) {
	end := time.Now().Add(24 * time.Hour).Unix()
	f, calls := sites(t, map[string]int{"gonegonegon": 404, "elsewhereno": 401}, files(end))
	title := Title{IMDb: "tt0133093", Videos: []Video{
		{ID: "gonegonegon", Language: "pt"}, {ID: "portugues11", Language: "pt"}, {ID: "elsewhereno", Language: "en"}, {ID: "english1111", Language: "en"},
		{ID: "english1111"}, {ID: "x"}, {ID: "../../etc/pw"},
	}}
	file := fmt.Sprintf("https://videos.example/720.mp4?Expires=%d&Signature=x", end)
	want := "portugues11 " + file + " english1111"
	got := f.Find(context.Background(), title)
	if names(got) != want {
		t.Fatalf("found %s\nwant  %s", names(got), want)
	}
	if got[1].Seconds != 147 || got[1].Kind != KindFile || got[0].Language != "pt" {
		t.Errorf("details = %+v", got)
	}
	n := calls.Load()
	if n != 5 { // four videos and the file
		t.Errorf("asked %d times", n)
	}
	if names(f.Find(context.Background(), title)) != want || calls.Load() != n {
		t.Errorf("asked again (%d calls)", calls.Load())
	}
}

func TestFindWithoutAnswers(t *testing.T) {
	// IMDb down and YouTube with a problem of its own: the videos still go.
	f, calls := sites(t, map[string]int{"portugues11": 500}, "")
	got := f.Find(context.Background(), Title{IMDb: "tt0133093", Videos: []Video{{ID: "portugues11", Language: "pt"}}})
	if names(got) != "portugues11" {
		t.Fatalf("found %q", names(got))
	}
	n := calls.Load()
	f.Find(context.Background(), Title{IMDb: "tt0133093"})
	if calls.Load() != n { // a site that failed is left alone for a while
		t.Errorf("asked IMDb again at once")
	}
	// Nothing known.
	if got := f.Find(context.Background(), Title{IMDb: "kitsu:1"}); got == nil || len(got) != 0 {
		t.Errorf("found %+v", got)
	}
}

func TestExpiredFileIsNotKept(t *testing.T) {
	end := time.Now().Add(10 * time.Minute).Unix()
	f, calls := sites(t, nil, files(end))
	title := Title{IMDb: "tt0133093"}
	if got := f.Find(context.Background(), title); len(got) != 1 {
		t.Fatalf("found %+v", got)
	}
	f.Find(context.Background(), title)
	if calls.Load() != 2 {
		t.Errorf("an address about to end was kept (%d calls)", calls.Load())
	}
	for _, c := range []struct{ answer string }{{`{"data":{"title":null}}`}, {`{"data":{"title":{"latestTrailer":null}}}`}, {`{"data":{"title":{"latestTrailer":{"playbackURLs":[{"videoDefinition":"DEF_720p","videoMimeType":"MP4","url":"http://plain.example/v.mp4"}]}}}}`}} {
		f, _ := sites(t, nil, c.answer)
		if got := f.Find(context.Background(), title); len(got) != 0 {
			t.Errorf("%s: found %+v", c.answer, got)
		}
	}
}
