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

func addonDeStreams(key, base string) addons.Installed {
	return addons.Installed{Key: key, TransportURL: base + "/" + key + "/manifest.json", Manifest: &stremio.Manifest{
		ID: key, Name: key, Types: []string{"movie"}, Resources: []stremio.Resource{{Name: "stream", Short: true}},
	}}
}

// The best ranked add-on answering ends the wait: the viewer does not wait
// for a slower one (it keeps answering in the background).
func TestStreamsAnswersWhenTheLeaderAnswers(t *testing.T) {
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/lento/") {
			select {
			case <-release:
			case <-time.After(5 * time.Second):
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"streams":[{"url":"https://exemplo.com/v.mp4","name":"1080p"}]}`)
	}))
	defer srv.Close()
	defer close(release)
	client := stremio.NewClient(srv.Client(), cache.New[[]byte](100), 10*time.Second)
	g := New(client, 10*time.Second, slog.New(slog.NewTextHandler(io.Discard, nil)))
	g.SoftTimeout = 4 * time.Second
	list := []addons.Installed{addonDeStreams("lider", srv.URL), addonDeStreams("lento", srv.URL)}

	start := time.Now()
	out, err := g.Streams(context.Background(), list, "movie", "tt1")
	if err != nil {
		t.Fatal(err)
	}
	if el := time.Since(start); el > StreamGrace {
		t.Fatalf("streams took %v: waited for the slower add-on", el)
	}
	if len(out) != 2 || len(out[0].Streams) != 1 || !out[1].Pending {
		t.Fatalf("unexpected answer: %+v", out)
	}
	// One that is as fast as the leader joins the answer.
	list = append(list, addonDeStreams("rapido", srv.URL))
	for range 3 {
		out, err = g.Streams(context.Background(), list, "movie", "tt1")
		if err != nil || len(out[0].Streams) != 1 || len(out[2].Streams) != 1 || !out[1].Pending {
			t.Fatalf("a fast add-on was left out: %+v (%v)", out, err)
		}
	}
}
