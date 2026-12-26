package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/config"
	"github.com/dhqdev/vision/backend/internal/library"
	"github.com/dhqdev/vision/backend/internal/netguard"
	"github.com/dhqdev/vision/backend/internal/push"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// fakeAddon is a minimal Stremio add-on used by the integration tests.
func fakeAddon(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	var base string
	writeJSONResp := func(w http.ResponseWriter, v any) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		_ = json.NewEncoder(w).Encode(v)
	}
	metas := []map[string]any{
		{"id": "tt0111161", "type": "movie", "name": "Um Sonho de Liberdade", "poster": "https://img.example/1.jpg", "genres": []string{"Drama"}},
		{"id": "tt0133093", "type": "movie", "name": "Matrix", "poster": "https://img.example/2.jpg", "genres": []string{"Action"}},
	}
	mux.HandleFunc("/manifest.json", func(w http.ResponseWriter, r *http.Request) {
		writeJSONResp(w, map[string]any{
			"id": "org.vision.fake", "version": "1.0.0", "name": "Fake Add-on", "description": "integration test add-on",
			"types":      []string{"movie", "series"},
			"idPrefixes": []string{"tt"},
			"resources":  []any{"catalog", "meta", "stream", "subtitles"},
			"catalogs": []any{map[string]any{
				"type": "movie", "id": "top", "name": "Populares",
				"extra": []any{map[string]any{"name": "search"}, map[string]any{"name": "genre", "options": []string{"Drama", "Action"}}, map[string]any{"name": "skip"}},
			}},
		})
	})
	mux.HandleFunc("/catalog/movie/{rest...}", func(w http.ResponseWriter, r *http.Request) {
		rest := r.PathValue("rest")
		out := metas
		switch {
		case rest == "top.json":
		case strings.HasPrefix(rest, "top/search="):
			out = metas[1:]
		case strings.HasPrefix(rest, "top/genre=Drama"):
			out = metas[:1]
		default:
			http.NotFound(w, r)
			return
		}
		writeJSONResp(w, map[string]any{"metas": out})
	})
	mux.HandleFunc("/meta/movie/tt0111161.json", func(w http.ResponseWriter, r *http.Request) {
		writeJSONResp(w, map[string]any{"meta": map[string]any{
			"id": "tt0111161", "type": "movie", "name": "Um Sonho de Liberdade", "releaseInfo": 1994, "imdbRating": "9.3",
			"description": "Dois homens presos...", "runtime": "142 min",
		}})
	})
	mux.HandleFunc("/stream/movie/tt0111161.json", func(w http.ResponseWriter, r *http.Request) {
		writeJSONResp(w, map[string]any{"streams": []any{
			map[string]any{"name": "Fake\n720p", "title": "Movie.720p.WEB.x264.mp4\n👤 5 💾 900 MB", "url": base + "/media/movie.mp4"},
			map[string]any{"name": "Fake\n1080p", "title": "Movie.1080p.BluRay.x265.Dublado\n👤 80 💾 2.1 GB",
				"infoHash": "c9e15763f722f23e98a29decdfae341b98d53056", "fileIdx": 0, "sources": []string{"tracker:udp://tracker.example:1337/announce"}},
			map[string]any{"name": "Trailer", "ytId": "dQw4w9WgXcQ"},
			map[string]any{"name": "Sem fonte"},
		}})
	})
	mux.HandleFunc("/subtitles/movie/{rest...}", func(w http.ResponseWriter, r *http.Request) {
		writeJSONResp(w, map[string]any{"subtitles": []any{
			map[string]any{"id": "en1", "url": base + "/subs/en.srt", "lang": "eng"},
			map[string]any{"id": "pt1", "url": base + "/subs/pt.srt", "lang": "pob"},
		}})
	})
	mux.HandleFunc("/subs/{name}", func(w http.ResponseWriter, r *http.Request) {
		// Windows-1252 encoded "Olá" to exercise charset detection.
		_, _ = w.Write([]byte("1\r\n00:00:01,000 --> 00:00:02,000\r\nOl\xe1\r\n"))
	})
	mux.HandleFunc("/media/movie.mp4", func(w http.ResponseWriter, r *http.Request) {
		http.ServeContent(w, r, "movie.mp4", time.Time{}, bytes.NewReader(bytes.Repeat([]byte("0123456789"), 1000)))
	})
	srv := httptest.NewServer(mux)
	base = srv.URL
	t.Cleanup(srv.Close)
	return srv
}

type testAPI struct {
	t      *testing.T
	srv    *httptest.Server
	store  *store.Store
	auth   *auth.Service
	addons *addons.Service
	router *routing.Tracker
	agg    *aggregator.Aggregator
	cfg    *config.Config
}

func newTestAPI(t *testing.T, defaults []string, allowRegistration bool, more ...func(*Deps)) *testAPI {
	t.Helper()
	// On disk, like in production: reads and writes use separate connections.
	st, err := store.Open(filepath.Join(t.TempDir(), "vision.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	cfg := &config.Config{
		JWTSecret: []byte("test-secret-test-secret-test-secret!"), AccessTokenTTL: time.Hour, RefreshTokenTTL: 24 * time.Hour,
		AllowRegistration: allowRegistration, CORSOrigins: []string{"*"}, StreamTokenTTL: time.Hour,
		AuthRatePerMinute: 1000, APIRatePerMinute: 10000, MaxRequestBodySize: 1 << 20,
		AddonTimeout: 5 * time.Second, AllowLoopback: true, AllowPrivateNetworks: true, DefaultAddons: defaults,
		Admin2FARemembered: 30 * 24 * time.Hour,
	}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	policy := netguard.Policy{AllowPrivate: true, AllowLoopback: true}
	client := stremio.NewClient(netguard.NewClient(policy, 10*time.Second), cache.New[[]byte](100), cfg.AddonTimeout)
	signer := streaming.NewSigner(cfg.JWTSecret, cfg.StreamTokenTTL)
	authSvc := auth.NewService(st, cfg.JWTSecret, cfg.AccessTokenTTL, cfg.RefreshTokenTTL)
	addonSvc := addons.NewService(st, client, cfg.DefaultAddons, nil, log)
	router := routing.New()
	addonSvc.SetRouter(router)
	agg := aggregator.New(client, cfg.AddonTimeout, log)
	agg.Router = router
	notifier, err := push.New(context.Background(), st, netguard.NewClient(policy, 5*time.Second), nil, "", log)
	if err != nil {
		t.Fatal(err)
	}
	deps := Deps{
		Config: cfg, Store: st, Auth: authSvc, Router: router, Push: notifier,
		Addons: addonSvc, Agg: agg,
		Library: library.New(st), Client: client, Signer: signer,
		Proxy: streaming.NewProxy(netguard.NewClient(policy, 0), signer), Subtitles: streaming.NewSubtitleConverter(netguard.NewClient(policy, 10*time.Second)),
		Log: log, StartedAt: time.Now(),
	}
	for _, f := range more {
		f(&deps)
	}
	h := New(deps)
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return &testAPI{t: t, srv: srv, store: st, auth: authSvc, addons: addonSvc, router: router, agg: agg, cfg: cfg}
}

// do sends a request and decodes the JSON answer into out (if not nil).
func (a *testAPI) do(method, path, token string, body any, wantStatus int, out any) http.Header {
	a.t.Helper()
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, a.srv.URL+path, rd)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		a.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != wantStatus {
		a.t.Fatalf("%s %s: status %d, want %d; body: %s", method, path, resp.StatusCode, wantStatus, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			a.t.Fatalf("%s %s: decode: %v; body: %s", method, path, err, raw)
		}
	}
	return resp.Header
}

func (a *testAPI) get(path, token string, wantStatus int) (int, []byte, http.Header) {
	a.t.Helper()
	req, _ := http.NewRequest(http.MethodGet, a.srv.URL+path, nil)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		a.t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if wantStatus != 0 && resp.StatusCode != wantStatus {
		a.t.Fatalf("GET %s: status %d want %d: %s", path, resp.StatusCode, wantStatus, b)
	}
	return resp.StatusCode, b, resp.Header
}

type tokenResp struct {
	AccessToken   string                `json:"accessToken"`
	RefreshToken  string                `json:"refreshToken"`
	User          store.User            `json:"user"`
	DefaultAddons addons.DefaultsResult `json:"defaultAddons"`
}

func TestAPIEndToEnd(t *testing.T) {
	addon := fakeAddon(t)
	api := newTestAPI(t, []string{addon.URL + "/manifest.json"}, true)

	// System
	api.do("GET", "/healthz", "", nil, 200, nil)
	api.do("GET", "/readyz", "", nil, 200, nil)
	var info struct {
		SetupRequired bool `json:"setupRequired"`
	}
	api.do("GET", "/api/info", "", nil, 200, &info)
	if !info.SetupRequired {
		t.Fatal("setupRequired should be true before the first account")
	}
	_, spec, _ := api.get("/api/openapi.yaml", "", 200)
	if !bytes.Contains(spec, []byte("openapi: 3.0.3")) {
		t.Fatal("openapi spec not served")
	}
	api.do("GET", "/api/addons", "", nil, 401, nil)
	api.do("GET", "/api/nope", "", nil, 404, nil)

	// Registration: the first user is admin and gets the default add-ons.
	var admin tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "Admin@Example.com", "password": "senha-forte-123", "name": "Admin"}, 201, &admin)
	if admin.User.Role != store.RoleAdmin || admin.User.Email != "admin@example.com" {
		t.Fatalf("first user = %+v", admin.User)
	}
	if len(admin.DefaultAddons.Installed) != 1 {
		t.Fatalf("default add-ons = %+v", admin.DefaultAddons)
	}
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "admin@example.com", "password": "outra-senha-123"}, 409, nil)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "x@example.com", "password": "curta"}, 400, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "admin@example.com", "password": "errada-123"}, 401, nil)
	tok := admin.AccessToken

	// Refresh rotation and reuse detection.
	var refreshed tokenResp
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": admin.RefreshToken}, 200, &refreshed)
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": admin.RefreshToken}, 401, nil)
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": refreshed.RefreshToken}, 401, nil) // family revoked
	var login tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "admin@example.com", "password": "senha-forte-123"}, 200, &login)
	tok = login.AccessToken

	// Add-ons
	var list struct {
		Addons []addons.Installed `json:"addons"`
	}
	api.do("GET", "/api/addons", tok, nil, 200, &list)
	if len(list.Addons) != 1 || list.Addons[0].Manifest.ID != "org.vision.fake" {
		t.Fatalf("addons = %+v", list.Addons)
	}
	key := list.Addons[0].Key
	var inspect map[string]any
	api.do("POST", "/api/addons/inspect", tok, map[string]string{"transportUrl": addon.URL}, 200, &inspect)
	if inspect["installed"] != true {
		t.Fatalf("inspect = %v", inspect)
	}
	api.do("POST", "/api/addons", tok, map[string]string{"transportUrl": "ftp://x"}, 400, nil)
	api.do("POST", "/api/addons", tok, map[string]string{"registryId": "nao-existe"}, 404, nil)
	api.do("POST", "/api/addons", tok, map[string]string{"registryId": "aiostreams"}, 422, nil)
	api.do("POST", "/api/addons", tok, map[string]string{"transportUrl": "http://169.254.169.254/manifest.json"}, 400, nil)
	api.do("GET", "/api/addons/"+key, tok, nil, 200, nil)
	api.do("POST", "/api/addons/"+key+"/refresh", tok, nil, 200, nil)

	var reg struct {
		Total  int `json:"total"`
		Addons []addons.RegistryItem
	}
	api.do("GET", "/api/registry?category=streams", tok, nil, 200, &reg)
	if reg.Total == 0 {
		t.Fatal("registry is empty")
	}

	// Discovery
	var types struct{ Types []string }
	api.do("GET", "/api/types", tok, nil, 200, &types)
	if len(types.Types) != 1 || types.Types[0] != "movie" {
		t.Fatalf("types = %v", types.Types)
	}
	var board struct{ Rows []aggregator.CatalogRow }
	api.do("GET", "/api/board", tok, nil, 200, &board)
	if len(board.Rows) != 1 || len(board.Rows[0].Items) != 2 || board.Rows[0].Error != "" {
		t.Fatalf("board = %+v", board.Rows)
	}
	var cat struct{ Row aggregator.CatalogRow }
	api.do("GET", "/api/catalog/"+key+"/movie/top?genre=Drama", tok, nil, 200, &cat)
	if len(cat.Row.Items) != 1 || cat.Row.Items[0].ID != "tt0111161" {
		t.Fatalf("genre catalog = %+v", cat.Row)
	}
	api.do("GET", "/api/catalog/"+key+"/movie/top?skip=abc", tok, nil, 400, nil)
	var search struct{ Merged []stremio.MetaPreview }
	api.do("GET", "/api/search?q=matrix", tok, nil, 200, &search)
	if len(search.Merged) != 1 || search.Merged[0].Name != "Matrix" {
		t.Fatalf("search = %+v", search.Merged)
	}
	var hist struct{ History []string }
	api.do("GET", "/api/search/history", tok, nil, 200, &hist)
	if len(hist.History) != 1 || hist.History[0] != "matrix" {
		t.Fatalf("history = %v", hist.History)
	}
	// Tirar um termo só deixa os outros.
	api.do("POST", "/api/search/history", tok, map[string]string{"q": "duna"}, 204, nil)
	api.do("DELETE", "/api/search/history?q=matrix", tok, nil, 204, nil)
	api.do("GET", "/api/search/history", tok, nil, 200, &hist)
	if len(hist.History) != 1 || hist.History[0] != "duna" {
		t.Fatalf("history after deleting one = %v", hist.History)
	}
	api.do("DELETE", "/api/search/history", tok, nil, 204, nil)
	api.do("GET", "/api/search/history", tok, nil, 200, &hist)
	if len(hist.History) != 0 {
		t.Fatalf("history after clearing = %v", hist.History)
	}
	api.do("POST", "/api/search/history", tok, map[string]string{"q": "matrix"}, 204, nil)
	api.do("GET", "/api/search", tok, nil, 400, nil)

	// Enquanto se digita: do que o servidor já viu, com erro de digitação e tudo.
	var sug struct {
		Items     []stremio.MetaPreview `json:"items"`
		Corrected string                `json:"corrected"`
	}
	api.do("GET", "/api/search/suggest?q=matr", tok, nil, 200, &sug)
	if len(sug.Items) != 1 || sug.Items[0].Name != "Matrix" || sug.Corrected != "" {
		t.Fatalf("suggest = %+v", sug)
	}
	api.do("GET", "/api/search/suggest?q=matirx", tok, nil, 200, &sug)
	if len(sug.Items) != 1 || sug.Corrected != "matrix" {
		t.Fatalf("suggest with a typo = %+v", sug)
	}
	api.do("GET", "/api/search/suggest", tok, nil, 400, nil)
	var live struct {
		Merged    []stremio.MetaPreview `json:"merged"`
		Corrected string                `json:"corrected"`
		Pending   int                   `json:"pending"`
	}
	api.do("GET", "/api/search?q=matirx&quick=true&save=false", tok, nil, 200, &live)
	if len(live.Merged) == 0 || live.Merged[0].Name != "Matrix" || live.Corrected != "matrix" || live.Pending != 0 {
		t.Fatalf("search with a typo = %+v", live)
	}

	var meta struct {
		Meta *stremio.Meta `json:"meta"`
	}
	api.do("GET", "/api/meta/movie/tt0111161", tok, nil, 200, &meta)
	if meta.Meta == nil || meta.Meta.Name != "Um Sonho de Liberdade" || meta.Meta.ReleaseInfo != "1994" {
		t.Fatalf("meta = %+v", meta.Meta)
	}
	api.do("GET", "/api/meta/movie/tt9999999", tok, nil, 404, nil)

	// Streams: sorted by quality, torrent disabled on this server.
	var streams struct {
		Total   int          `json:"total"`
		Streams []StreamItem `json:"streams"`
	}
	api.do("GET", "/api/streams/movie/tt0111161?sort=quality", tok, nil, 200, &streams)
	if streams.Total != 3 || len(streams.Streams) != 3 {
		t.Fatalf("streams = %d/%d", len(streams.Streams), streams.Total)
	}
	first := streams.Streams[0]
	if first.Info.Resolution != 1080 || !first.P2P || first.Playback.Reason == "" {
		t.Fatalf("first stream = %+v", first)
	}
	api.do("GET", "/api/streams/movie/tt0111161?hideP2P=true", tok, nil, 200, &streams)
	var httpStream *StreamItem
	for i := range streams.Streams {
		if streams.Streams[i].P2P {
			t.Fatal("hideP2P returned a torrent")
		}
		if streams.Streams[i].Playback.Kind == streaming.KindHTTP {
			httpStream = &streams.Streams[i]
		}
	}
	if httpStream == nil || httpStream.Playback.ProxyURL == "" {
		t.Fatal("http stream with proxy URL missing")
	}

	// Signed proxy with Range.
	req, _ := http.NewRequest("GET", api.srv.URL+httpStream.Playback.ProxyURL, nil)
	req.Header.Set("Range", "bytes=0-9")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusPartialContent || string(body) != "0123456789" {
		t.Fatalf("proxy range: %d %q", resp.StatusCode, body)
	}
	// Tampered / unsigned media URLs are refused.
	api.get(strings.Replace(httpStream.Playback.ProxyURL, "sig=", "sig=x", 1), "", 403)
	api.get("/api/stream/proxy?u="+addon.URL+"/media/movie.mp4", "", 403)

	// Subtitles: preferred language (pt-BR -> "pob") first, converted to VTT.
	var subs struct{ Subtitles []SubtitleItem }
	api.do("GET", "/api/subtitles/movie/tt0111161", tok, nil, 200, &subs)
	if len(subs.Subtitles) != 2 || subs.Subtitles[0].Lang != "pob" {
		t.Fatalf("subtitles = %+v", subs.Subtitles)
	}
	_, vtt, hdr := api.get(subs.Subtitles[0].VTTURL, "", 200)
	if !strings.HasPrefix(string(vtt), "WEBVTT") || !strings.Contains(string(vtt), "Olá") || !strings.HasPrefix(hdr.Get("Content-Type"), "text/vtt") {
		t.Fatalf("vtt = %q (%s)", vtt, hdr.Get("Content-Type"))
	}

	// Resolve arbitrary streams.
	var resolved struct{ Playback streaming.Playback }
	api.do("POST", "/api/stream/resolve", tok, map[string]string{"url": "magnet:?xt=urn:btih:c9e15763f722f23e98a29decdfae341b98d53056"}, 200, &resolved)
	if resolved.Playback.Kind != streaming.KindTorrent {
		t.Fatalf("resolve = %+v", resolved.Playback)
	}
	api.do("GET", "/api/stream/torrents", tok, nil, 503, nil)

	// Library & progress
	api.do("PUT", "/api/library/movie/tt0111161", tok, map[string]string{"name": "Um Sonho de Liberdade"}, 200, nil)
	var lib struct{ Items []store.LibraryItem }
	api.do("GET", "/api/library", tok, nil, 200, &lib)
	if len(lib.Items) != 1 {
		t.Fatalf("library = %+v", lib.Items)
	}
	var prog library.ProgressResult
	for off := int64(60_000); off <= 600_000; off += 60_000 {
		api.do("POST", "/api/library/movie/tt0111161/progress", tok, map[string]any{"timeOffset": off, "duration": 800_000}, 200, &prog)
	}
	if prog.Item == nil || prog.Item.State.TimesWatched != 1 {
		t.Fatalf("progress = %+v", prog.Item)
	}
	api.do("GET", "/api/library/continue-watching", tok, nil, 200, &lib)
	if len(lib.Items) != 1 {
		t.Fatalf("continue watching = %d", len(lib.Items))
	}
	api.do("POST", "/api/library/movie/tt0111161/dismiss", tok, nil, 200, nil)
	api.do("GET", "/api/library/continue-watching", tok, nil, 200, &lib)
	if len(lib.Items) != 0 {
		t.Fatal("dismissed item still in continue watching")
	}
	api.do("POST", "/api/library/movie/tt0111161/progress", tok, map[string]any{"timeOffset": -5}, 400, nil)
	api.do("POST", "/api/library/series/tt0944947/watched", tok, map[string]any{"name": "GoT", "videoIds": []string{"tt0944947:1:1"}}, 200, nil)
	api.do("DELETE", "/api/library/movie/tt0111161", tok, nil, 200, nil)
	api.do("DELETE", "/api/library/movie/tt0111161?purge=true", tok, nil, 204, nil)
	api.do("GET", "/api/library/movie/tt0111161", tok, nil, 404, nil)

	// Settings
	var settings library.Settings
	api.do("PATCH", "/api/settings", tok, map[string]any{"streamSort": "seeders", "subtitleLanguages": []string{"en"}}, 200, &settings)
	if settings.StreamSort != "seeders" {
		t.Fatalf("settings = %+v", settings)
	}
	api.do("PATCH", "/api/settings", tok, map[string]any{"subtitleSize": 1000}, 400, nil)
	api.do("DELETE", "/api/settings", tok, nil, 200, &settings)

	// Second user: regular role, isolated collection, no admin access.
	var user tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "user@example.com", "password": "senha-do-user"}, 201, &user)
	if user.User.Role != store.RoleUser {
		t.Fatalf("second user role = %s", user.User.Role)
	}
	api.do("GET", "/api/admin/stats", user.AccessToken, nil, 403, nil)
	api.do("POST", "/api/registry/sync", user.AccessToken, nil, 403, nil)
	api.do("GET", "/api/library/series/tt0944947", user.AccessToken, nil, 404, nil)

	// Before the first sync the list is empty, not null: the admin page reads it as a list.
	var registry map[string]any
	api.do("GET", "/api/registry/sync", tok, nil, 200, &registry)
	if last, ok := registry["lastSync"].([]any); !ok || len(last) != 0 {
		t.Fatalf("lastSync = %#v", registry["lastSync"])
	}

	// Admin
	var stats map[string]any
	api.do("GET", "/api/admin/stats", tok, nil, 200, &stats)
	if stats["users"].(float64) != 2 {
		t.Fatalf("stats = %v", stats)
	}
	var users struct{ Users []store.User }
	api.do("GET", "/api/admin/users", tok, nil, 200, &users)
	api.do("PATCH", "/api/admin/users/"+login.User.ID, tok, map[string]any{"role": "user"}, 409, nil) // last admin
	api.do("PATCH", "/api/admin/users/"+user.User.ID, tok, map[string]any{"disabled": true}, 200, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "user@example.com", "password": "senha-do-user"}, 403, nil)
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": user.RefreshToken}, 401, nil)
	api.do("DELETE", "/api/admin/users/"+user.User.ID, tok, nil, 204, nil)
	api.do("POST", "/api/admin/cache/purge", tok, nil, 200, nil)

	// Profile
	api.do("PATCH", "/api/me", tok, map[string]string{"name": "Administrador"}, 200, nil)
	var pw tokenResp
	api.do("PUT", "/api/me/password", tok, map[string]string{"currentPassword": "senha-forte-123", "newPassword": "nova-senha-456"}, 200, &pw)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "admin@example.com", "password": "nova-senha-456"}, 200, nil)
	api.do("DELETE", "/api/me", pw.AccessToken, map[string]string{"password": "nova-senha-456"}, 409, nil) // last admin
	// The new password ended the session of the previous token.
	api.do("GET", "/api/me", tok, nil, 401, nil)
	tok = pw.AccessToken

	// Remove the add-on, then discovery has nothing to ask.
	api.do("DELETE", "/api/addons/"+key, tok, nil, 204, nil)
	api.do("GET", "/api/meta/movie/tt0111161", tok, nil, 404, nil)
	api.do("POST", "/api/addons/reset", tok, nil, 200, &list)
	if len(list.Addons) != 1 {
		t.Fatalf("reset should reinstall the defaults: %d", len(list.Addons))
	}
}

func TestRegistrationClosed(t *testing.T) {
	api := newTestAPI(t, nil, false)
	// The very first account is always allowed (it becomes the admin).
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "a@example.com", "password": "12345678"}, 201, nil)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "b@example.com", "password": "12345678"}, 403, nil)
}

func TestCORSPreflight(t *testing.T) {
	api := newTestAPI(t, nil, true)
	req, _ := http.NewRequest(http.MethodOptions, api.srv.URL+"/api/addons", nil)
	req.Header.Set("Origin", "http://localhost:5173")
	req.Header.Set("Access-Control-Request-Method", "POST")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusNoContent || resp.Header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("preflight: %d %v", resp.StatusCode, resp.Header)
	}
}

func TestRateLimit(t *testing.T) {
	l := newRateLimiter(3)
	for i := 0; i < 3; i++ {
		if !l.allow("ip") {
			t.Fatalf("request %d refused", i)
		}
	}
	if l.allow("ip") {
		t.Fatal("4th request allowed")
	}
	if !l.allow("other") {
		t.Fatal("limits must be per key")
	}
	_ = fmt.Sprint()
}

func TestClientIPBehindProxy(t *testing.T) {
	s := &Server{Deps: Deps{Config: &config.Config{TrustProxy: true}}}
	r := httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "172.18.0.5:1234"
	r.Header.Set("X-Forwarded-For", "6.6.6.6, 203.0.113.9")
	if got := s.clientIP(r); got != "203.0.113.9" {
		t.Fatalf("spoofable first XFF entry used: %s", got)
	}
	r.Header.Set("X-Real-Ip", "198.51.100.7")
	if got := s.clientIP(r); got != "198.51.100.7" {
		t.Fatalf("X-Real-IP ignored: %s", got)
	}
	s.Config.TrustProxy = false
	if got := s.clientIP(r); got != "172.18.0.5" {
		t.Fatalf("untrusted proxy headers used: %s", got)
	}
}

func TestSPAHandler(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>vision</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	_ = os.MkdirAll(filepath.Join(dir, "assets"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "assets", "app.js"), []byte("console.log(1)"), 0o644)
	_ = os.MkdirAll(filepath.Join(dir, "apps"), 0o755)
	_ = os.WriteFile(filepath.Join(dir, "apps", "VisionTV.apk"), []byte("PK apk"), 0o644)
	h := spaHandler(dir)
	// The TV apps: right type, and a real 404 when they were not built.
	apk := httptest.NewRecorder()
	h.ServeHTTP(apk, httptest.NewRequest("GET", "/apps/VisionTV.apk", nil))
	if apk.Code != 200 || apk.Header().Get("Content-Type") != "application/vnd.android.package-archive" {
		t.Errorf("apk: %d %q", apk.Code, apk.Header().Get("Content-Type"))
	}
	semApp := httptest.NewRecorder()
	h.ServeHTTP(semApp, httptest.NewRequest("GET", "/apps/apps.json", nil))
	if semApp.Code != 404 {
		t.Errorf("missing app: %d %q", semApp.Code, semApp.Body.String())
	}
	for path, want := range map[string]string{"/": "vision", "/library": "vision", "/assets/app.js": "console.log(1)"} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if rec.Code != 200 || !strings.Contains(rec.Body.String(), want) {
			t.Errorf("%s: %d %q", path, rec.Code, rec.Body.String())
		}
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/../../etc/passwd", nil))
	if strings.Contains(rec.Body.String(), "root:") {
		t.Fatal("path traversal")
	}
}

// TestWebDirServer builds the full server with the web interface embedded
// (VISION_WEB_DIR): routing must not conflict and /api must stay JSON.
func TestWebDirServer(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("<html>vision web</html>"), 0o644); err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	cfg := &config.Config{JWTSecret: []byte("test-secret-test-secret-test-secret!"), AccessTokenTTL: time.Hour, RefreshTokenTTL: time.Hour,
		CORSOrigins: []string{"*"}, AuthRatePerMinute: 100, APIRatePerMinute: 100, MaxRequestBodySize: 1 << 20, WebDir: dir}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	client := stremio.NewClient(netguard.NewClient(netguard.Policy{}, time.Second), cache.New[[]byte](10), time.Second)
	h := New(Deps{Config: cfg, Store: st, Auth: auth.NewService(st, cfg.JWTSecret, time.Hour, time.Hour),
		Addons: addons.NewService(st, client, nil, nil, log), Agg: aggregator.New(client, time.Second, log), Library: library.New(st),
		Client: client, Signer: streaming.NewSigner(cfg.JWTSecret, time.Hour), Log: log, StartedAt: time.Now()})
	for _, c := range []struct {
		method, path string
		code         int
		body         string
	}{
		{"GET", "/", 200, "vision web"},
		{"GET", "/library/x", 200, "vision web"},
		{"HEAD", "/", 200, ""},
		{"POST", "/", 405, "method_not_allowed"},
		{"GET", "/api/nope", 404, "not_found"},
		{"GET", "/api/version", 200, "version"},
	} {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(c.method, c.path, nil))
		if rec.Code != c.code || !strings.Contains(rec.Body.String(), c.body) {
			t.Errorf("%s %s: %d %q", c.method, c.path, rec.Code, rec.Body.String())
		}
	}
}
