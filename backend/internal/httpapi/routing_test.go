package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/routing"
)

// switchableAddon streams movies and live TV; it can be taken down.
func switchableAddon(t *testing.T, name string, delay time.Duration, down *atomic.Bool) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	var base string
	send := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("/manifest.json", func(w http.ResponseWriter, r *http.Request) {
		send(w, map[string]any{
			"id": "org.vision." + name, "version": "1.0.0", "name": name,
			"types": []string{"movie", "tv"}, "idPrefixes": []string{"tt", "ch:"},
			"resources": []string{"catalog", "stream"},
			"catalogs":  []any{map[string]any{"type": "tv", "id": "canais", "name": "Canais"}},
		})
	})
	mux.HandleFunc("/catalog/tv/canais.json", func(w http.ResponseWriter, r *http.Request) {
		send(w, map[string]any{"metas": []any{map[string]any{"id": "ch:noticias", "type": "tv", "name": "Notícias 24h"}}})
	})
	mux.HandleFunc("/stream/{type}/{id}", func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "fora", http.StatusInternalServerError)
			return
		}
		time.Sleep(delay)
		if r.PathValue("type") == "tv" {
			send(w, map[string]any{"streams": []any{map[string]any{"name": name + " ao vivo", "url": base + "/live/index.m3u8"}}})
			return
		}
		send(w, map[string]any{"streams": []any{
			map[string]any{"name": name + " 1080p", "title": "Filme.1080p.WEB", "url": base + "/media/a.mp4"},
			map[string]any{"name": name + " 720p", "title": "Filme.720p.WEB", "url": base + "/media/b.mp4"},
		}})
	})
	srv := httptest.NewServer(mux)
	base = srv.URL
	t.Cleanup(srv.Close)
	return srv
}

type routingView struct {
	Kinds []struct {
		Kind    string          `json:"kind"`
		Label   string          `json:"label"`
		Best    *routing.Entry  `json:"best"`
		Ranking []routing.Entry `json:"ranking"`
	} `json:"kinds"`
	Changes  []routing.Change `json:"changes"`
	Settings map[string]any   `json:"settings"`
}

func (v routingView) kind(k string) (best string, ranking []routing.Entry) {
	for _, x := range v.Kinds {
		if x.Kind == k {
			if x.Best != nil {
				best = x.Best.Addon.Key
			}
			return best, x.Ranking
		}
	}
	return "", nil
}

func TestAutomaticRouting(t *testing.T) {
	var fastDown, slowDown atomic.Bool
	fast := switchableAddon(t, "Rapido", 0, &fastDown)
	slow := switchableAddon(t, "Lento", 3*time.Second, &slowDown)
	api := newTestAPI(t, nil, true)
	api.agg.SoftTimeout = 5 * time.Second // the answer still comes ~StreamGrace after the first streams
	ctx := context.Background()

	var user tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "user@example.com", "password": "senha-forte-123"}, 201, &user)
	if _, _, err := api.auth.EnsureSuperAdmin(ctx, "root@example.com", "super-senha-123"); err != nil {
		t.Fatal(err)
	}
	var root tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)
	sa, tok := root.AccessToken, user.AccessToken

	var fastA, slowA addons.SystemAddon
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": slow.URL}, 201, &slowA)
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": fast.URL}, 201, &fastA)

	// The health checks already measured both, for movies and live TV
	// (sampled from the add-on's own catalog).
	var v routingView
	api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
	if best, rk := v.kind("movie"); best != fastA.Key || len(rk) != 2 {
		t.Fatalf("movie ranking: best %q %+v", best, rk)
	}
	if best, rk := v.kind("tv"); best != fastA.Key || len(rk) != 2 || rk[0].Samples == 0 {
		t.Fatalf("live TV ranking: best %q %+v", best, rk)
	}
	api.do("GET", "/api/superadmin/routing", tok, nil, 403, nil)

	// The user does not choose: the best add-on comes first, the recommended
	// stream is picked, and the slow add-on does not hold the answer.
	start := time.Now()
	sr := getStreams(t, api, sa, "/api/streams/movie/tt0000001")
	if took := time.Since(start); took > aggregator.StreamGrace+time.Second {
		t.Fatalf("answer waited for the slow add-on: %v", took)
	}
	if len(sr.Addons) != 2 || sr.Addons[0].Addon.Key != fastA.Key || !sr.Addons[0].Best || sr.Addons[0].Rank != 1 || !sr.Addons[1].Pending {
		t.Fatalf("addons = %+v", sr.Addons)
	}
	if sr.Recommended == nil || sr.Recommended.Addon.Key != fastA.Key || sr.Recommended.Info.Resolution != 1080 || len(sr.Alternatives) == 0 {
		t.Fatalf("recommended = %+v", sr.Recommended)
	}
	if sr.Routing.Kind != "movie" || sr.Routing.Best == nil || sr.Routing.Best.Key != fastA.Key {
		t.Fatalf("routing = %+v", sr.Routing)
	}
	// The client gets the same choice, but nothing that says where it comes
	// from: no add-on list, names, or release names.
	cv := getStreams(t, api, tok, "/api/streams/movie/tt0000001")
	if len(cv.Addons) != 0 || cv.Routing.Best != nil || cv.Recommended == nil || cv.Recommended.Addon.Name != "" ||
		cv.Recommended.Addon.Key == fastA.Key || cv.Recommended.Info.Resolution != 1080 || cv.Recommended.Stream.Name != cv.Recommended.Label {
		t.Fatalf("client view = %+v / %+v", cv.Addons, cv.Recommended)
	}
	// The slow one finishes in the background and is measured anyway.
	deadline := time.Now().Add(8 * time.Second)
	for {
		_, rk := func() (string, []routing.Entry) {
			api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
			return v.kind("movie")
		}()
		var slowSamples int64
		for _, e := range rk {
			if e.Addon.Key == slowA.Key {
				slowSamples = e.Samples
			}
		}
		if slowSamples >= 2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("slow add-on not measured in the background: %+v", rk)
		}
		time.Sleep(100 * time.Millisecond)
	}

	// The best add-on goes down: after a few failures it is skipped and the
	// other one takes over, without anyone touching anything.
	fastDown.Store(true)
	for i := 2; i <= 2+routing.FailThreshold; i++ {
		getStreams(t, api, tok, fmt.Sprintf("/api/streams/movie/tt%07d", i))
	}
	api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
	if best, _ := v.kind("movie"); best != slowA.Key {
		t.Fatalf("leader did not switch: %q", best)
	}
	if len(v.Changes) == 0 || v.Changes[0].To.Key != slowA.Key || v.Changes[0].Kind != "movie" || v.Changes[0].Reason != "o anterior está fora do ar" {
		t.Fatalf("changes = %+v", v.Changes)
	}
	api.agg.SoftTimeout = 0
	sr = getStreams(t, api, sa, "/api/streams/movie/tt0000099")
	if sr.Addons[0].Addon.Key != slowA.Key || !sr.Addons[0].Best || !sr.Addons[1].Skipped || sr.Recommended == nil || sr.Recommended.Addon.Key != slowA.Key {
		t.Fatalf("after the switch: %+v / %+v", sr.Addons, sr.Recommended)
	}

	// Playback reports: the client sends back the opaque key it was given.
	cv = getStreams(t, api, tok, "/api/streams/movie/tt0000099")
	api.do("POST", "/api/streams/report", tok, map[string]any{"addonKey": cv.Recommended.Addon.Key, "type": "movie", "ok": true}, 204, nil)
	api.do("POST", "/api/streams/report", tok, map[string]any{"addonKey": "nao-existe", "type": "movie", "ok": false}, 204, nil)
	api.do("POST", "/api/streams/report", tok, map[string]any{"type": "movie"}, 400, nil)
	api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
	_, rk := v.kind("movie")
	if rk[0].Addon.Key != slowA.Key || rk[0].PlaybackSamples != 1 || rk[0].Playback != 1 {
		t.Fatalf("playback report not counted: %+v", rk[0])
	}

	// Removing an add-on drops it from the ranking; reset starts over.
	api.do("DELETE", "/api/superadmin/addons/"+fastA.Key, sa, nil, 204, nil)
	api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
	if _, rk := v.kind("movie"); len(rk) != 1 {
		t.Fatalf("removed add-on still ranked: %+v", rk)
	}
	api.do("POST", "/api/superadmin/routing/reset", sa, nil, 204, nil)
	api.do("GET", "/api/superadmin/routing", sa, nil, 200, &v)
	if best, rk := v.kind("movie"); best != "" || len(rk) != 1 || rk[0].Score != -1 {
		t.Fatalf("after reset: %q %+v", best, rk)
	}
}
