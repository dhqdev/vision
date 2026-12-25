package stremio

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/cache"
)

// An add-on that failed is not waited for again: once its failure memory is
// over, the next screen gets the old error at once and a new attempt runs in
// the background; when it answers, the catalog is served from the cache.
func TestFlakyCatalogIsRetriedInBackground(t *testing.T) {
	var up atomic.Bool
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if !up.Load() {
			http.Error(w, "down", http.StatusBadGateway)
			return
		}
		time.Sleep(300 * time.Millisecond) // slow but working again
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"metas":[]}`))
	}))
	defer srv.Close()
	c := NewClient(srv.Client(), cache.New[[]byte](100), 5*time.Second)
	u := srv.URL + "/catalog/movie/top.json"
	ctx := context.Background()

	if _, err := c.GetURL(ctx, u, ResourceCatalog); err == nil {
		t.Fatal("first request: want the add-on error")
	}
	if _, err := c.GetURL(ctx, u, ResourceCatalog); err == nil || hits.Load() != 1 {
		t.Fatalf("second request: want the remembered error without a new request (hits=%d)", hits.Load())
	}

	up.Store(true)
	c.failed.Delete(u) // the short failure memory is over
	t0 := time.Now()
	if _, err := c.GetURL(ctx, u, ResourceCatalog); err == nil {
		t.Fatal("flaky add-on: want the old error at once")
	}
	if d := time.Since(t0); d > 150*time.Millisecond {
		t.Fatalf("flaky add-on made the request wait %v", d)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if b, err := c.GetURL(ctx, u, ResourceCatalog); err == nil {
			if string(b) != `{"metas":[]}` {
				t.Fatalf("body = %q", b)
			}
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the background attempt never filled the cache")
		}
		time.Sleep(50 * time.Millisecond)
	}
	if _, ok := c.flaky.Get(u); ok {
		t.Fatal("a working add-on is still marked as flaky")
	}
}

func TestPreviewDropsDetailOnlyFields(t *testing.T) {
	long := ""
	for len([]rune(long)) < 400 {
		long += "ação "
	}
	m := MetaPreview{ID: "tt1", Name: "X", Description: long, Links: []MetaLink{{Name: "a"}}, Trailers: []Trailer{{Source: "y"}}, Genres: []string{"Drama"}}
	list := []MetaPreview{m}
	p := Previews(list)[0]
	if p.Links != nil || p.Trailers != nil {
		t.Fatal("links/trailers kept")
	}
	if n := len([]rune(p.Description)); n > previewDescription+1 {
		t.Fatalf("description has %d runes", n)
	}
	if len(p.Genres) != 1 || p.ID != "tt1" {
		t.Fatal("list fields lost")
	}
	if list[0].Links == nil || list[0].Description != long {
		t.Fatal("Previews changed the original (cached) items")
	}
}

// An add-on slower than the timeout: the screen gives up, but the answer still
// lands in the cache (one request only) instead of being asked again forever.
func TestSlowCatalogLandsInTheCache(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(400 * time.Millisecond)
		_, _ = w.Write([]byte(`{"metas":[]}`))
	}))
	defer srv.Close()
	c := NewClient(srv.Client(), cache.New[[]byte](100), 100*time.Millisecond)
	c.SlowTimeout = 5 * time.Second
	u := srv.URL + "/catalog/movie/top.json"

	t0 := time.Now()
	if _, err := c.GetURL(context.Background(), u, ResourceCatalog); err == nil {
		t.Fatal("want the timeout")
	}
	if d := time.Since(t0); d > 300*time.Millisecond {
		t.Fatalf("the caller waited %v", d)
	}
	deadline := time.Now().Add(3 * time.Second)
	for {
		if _, err := c.GetURL(context.Background(), u, ResourceCatalog); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the slow answer never reached the cache")
		}
	}
	if n := hits.Load(); n != 1 {
		t.Fatalf("%d requests, want 1", n)
	}
}

func TestRatingHasOneDecimal(t *testing.T) {
	for in, want := range map[string]Rating{
		`8.518`: "8.5", `"8.518"`: "8.5", `"7.97"`: "8.0", `8.1`: "8.1", `"9.3"`: "9.3", `8`: "8", `"8"`: "8", `""`: "", `null`: "", `"N/A"`: "N/A", `"1.2.3"`: "1.2.3",
	} {
		var m MetaPreview
		if err := json.Unmarshal([]byte(`{"imdbRating":`+in+`}`), &m); err != nil || m.IMDBRating != want {
			t.Errorf("%s: got %q (%v), want %q", in, m.IMDBRating, err, want)
		}
	}
}

func TestCompactCatalogDropsEpisodes(t *testing.T) {
	eps := strings.Repeat(`{"id":"tt1:1:1","title":"Episode"},`, 5000)
	body := []byte(`{"metas":[{"id":"tt1","type":"series","name":"X","poster":"p","imdbRating":8.1,"links":[{"name":"a","category":"Genres","url":"u"}],"videos":[` + strings.TrimSuffix(eps, ",") + `]}]}`)
	small := compactCatalog(body)
	if len(small) > 1000 {
		t.Fatalf("still %d bytes", len(small))
	}
	var before, after CatalogResponse
	if json.Unmarshal(body, &before) != nil || json.Unmarshal(small, &after) != nil || !reflect.DeepEqual(before, after) {
		t.Fatalf("the items changed: %+v / %+v", before, after)
	}
	if odd := []byte(strings.Repeat("x", compactOver)); string(compactCatalog(odd)) != string(odd) {
		t.Fatal("an answer that is not a catalog must be kept as it came")
	}
}
