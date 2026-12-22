package aggregator

import (
	"context"
	"fmt"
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

// serverWithSlow answers everything at once, except what is under /slow/.
func serverWithSlow(t *testing.T, delay time.Duration) (*Aggregator, string) {
	t.Helper()
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		who := "fast"
		if strings.HasPrefix(r.URL.Path, "/slow/") {
			who = "slow"
			select {
			case <-release:
			case <-time.After(delay):
			}
		}
		w.Header().Set("Content-Type", "application/json")
		if strings.Contains(r.URL.Path, "/meta/") {
			_, _ = fmt.Fprintf(w, `{"meta":{"id":"tt1","type":"movie","name":"%s"}}`, who)
			return
		}
		_, _ = io.WriteString(w, `{"metas":[{"id":"tt1","type":"movie","name":"Um"}]}`)
	}))
	t.Cleanup(func() { close(release); srv.Close() })
	client := stremio.NewClient(srv.Client(), cache.New[[]byte](500), 10*time.Second)
	return New(client, 10*time.Second, slog.New(slog.NewTextHandler(io.Discard, nil))), srv.URL
}

// A slow add-on with many catalogs does not hold back the rows of the others.
func TestBoardSlowAddonOnlyDelaysItself(t *testing.T) {
	g, base := serverWithSlow(t, 5*time.Second)
	g.BoardTimeout = 1500 * time.Millisecond
	addon := func(key string, n int) addons.Installed {
		var cats []stremio.Catalog
		for i := range n {
			cats = append(cats, cat("movie", fmt.Sprintf("%s%d", key, i), key))
		}
		a := inst(key, key, cats...)
		a.TransportURL = base + "/" + key + "/manifest.json"
		return a
	}
	list := []addons.Installed{addon("slow", 30), addon("fast", 12)}
	start := time.Now()
	rows := g.QuickBoard(context.Background(), list, "", "", 20)
	took := time.Since(start)
	for _, r := range rows[30:] {
		if r.Pending || len(r.Items) != 1 {
			t.Fatalf("fast row %s waited for the slow add-on: %+v", r.ID, r)
		}
	}
	if !rows[0].Pending {
		t.Error("the slow row should be pending")
	}
	// enough rows for the screen: no need to wait until the deadline
	if took >= g.BoardTimeout {
		t.Errorf("the quick board took %v with 12 rows ready", took)
	}
	// the TV channel list wants everybody who can make it: it uses the deadline
	start = time.Now()
	g.Board(context.Background(), list, "", "", 20)
	if took := time.Since(start); took < g.BoardTimeout {
		t.Errorf("the board gave up after %v, before its deadline", took)
	}
}

func TestMetaDoesNotWaitForASlowAddon(t *testing.T) {
	addon := func(key, base string) addons.Installed {
		return addons.Installed{Key: key, TransportURL: base + "/" + key + "/manifest.json", Manifest: &stremio.Manifest{
			ID: key, Name: key, Types: []string{"movie"}, Resources: []stremio.Resource{{Name: "meta", Short: true}},
		}}
	}
	t.Run("slow", func(t *testing.T) {
		g, base := serverWithSlow(t, 6*time.Second)
		start := time.Now()
		res, err := g.Meta(context.Background(), []addons.Installed{addon("slow", base), addon("fast", base)}, "movie", "tt1")
		if err != nil || res.Meta.Name != "fast" {
			t.Fatalf("meta = %+v, %v; want the fast add-on's", res, err)
		}
		if took := time.Since(start); took > MetaGrace+2*time.Second {
			t.Errorf("took %v", took)
		}
		if len(res.Attempts) != 2 || res.Attempts[0].OK || !res.Attempts[1].OK {
			t.Errorf("attempts = %+v", res.Attempts)
		}
	})
	t.Run("order kept", func(t *testing.T) {
		g, base := serverWithSlow(t, 150*time.Millisecond) // slower, but inside the grace
		res, err := g.Meta(context.Background(), []addons.Installed{addon("slow", base), addon("fast", base)}, "movie", "tt1")
		if err != nil || res.Meta.Name != "slow" {
			t.Fatalf("meta = %+v, %v; want the first add-on in the collection", res, err)
		}
	})
}
