package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/store"
)

// brokenAddon answers 500 for everything.
func brokenAddon(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	}))
	t.Cleanup(srv.Close)
	return srv
}

// flakyAddon has a valid manifest (stream add-on) but its stream endpoint fails.
func flakyAddon(t *testing.T) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/manifest.json", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "org.vision.flaky", "version": "2.0.0", "name": "Flaky Streams",
			"types": []string{"movie"}, "idPrefixes": []string{"tt"}, "resources": []string{"stream"}, "catalogs": []any{},
		})
	})
	mux.HandleFunc("/stream/", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "upstream down", http.StatusBadGateway)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

type streamsResp struct {
	Addons []struct {
		Addon   aggregator.AddonRef `json:"addon"`
		Count   int                 `json:"count"`
		Score   float64             `json:"score"`
		Rank    int                 `json:"rank"`
		Best    bool                `json:"best"`
		Skipped bool                `json:"skipped"`
		Pending bool                `json:"pending"`
		Error   string              `json:"error"`
	} `json:"addons"`
	Streams      []StreamItem `json:"streams"`
	Recommended  *StreamItem  `json:"recommended"`
	Alternatives []int        `json:"alternatives"`
	Routing      struct {
		Kind string       `json:"kind"`
		Best *routing.Ref `json:"best"`
	} `json:"routing"`
}

func (r streamsResp) count(title string) int {
	n := 0
	for _, s := range r.Streams {
		if strings.Contains(s.Stream.Title, title) || strings.Contains(s.Label, title) {
			n++
		}
	}
	return n
}

func getStreams(t *testing.T, api *testAPI, tok, path string) streamsResp {
	t.Helper()
	var r streamsResp
	api.do("GET", path, tok, nil, 200, &r)
	return r
}

type systemListResp struct {
	Summary struct {
		Total, Enabled, Online, Degraded, Offline, Unknown int
	} `json:"summary"`
	Addons []addons.SystemAddon `json:"addons"`
}

func TestSuperAdminSystemAddons(t *testing.T) {
	good, flaky, broken := fakeAddon(t), flakyAddon(t), brokenAddon(t)
	api := newTestAPI(t, nil, true)
	ctx := context.Background()

	// A regular admin (first account) and the super admin from the stack.
	var admin tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "admin@example.com", "password": "senha-forte-123"}, 201, &admin)
	if admin.User.SuperAdmin {
		t.Fatal("first account must not be super admin")
	}
	u, res, err := api.auth.EnsureSuperAdmin(ctx, "Root@Example.com", "super-senha-123")
	if err != nil || !res.Created || !u.SuperAdmin || u.Role != store.RoleAdmin {
		t.Fatalf("EnsureSuperAdmin = %+v %+v %v", u, res, err)
	}
	var root tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)
	if !root.User.SuperAdmin {
		t.Fatalf("login user = %+v", root.User)
	}
	sa, adm := root.AccessToken, admin.AccessToken

	// Access control.
	api.do("GET", "/api/superadmin/addons", "", nil, 401, nil)
	api.do("GET", "/api/superadmin/addons", adm, nil, 403, nil)
	api.do("POST", "/api/superadmin/addons", adm, map[string]string{"transportUrl": good.URL}, 403, nil)

	var list systemListResp
	api.do("GET", "/api/superadmin/addons", sa, nil, 200, &list)
	if len(list.Addons) != 0 {
		t.Fatalf("expected no system add-ons, got %d", len(list.Addons))
	}

	// Add: healthy, degraded, offline (rejected), duplicate.
	var okAddon, flakyA addons.SystemAddon
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": good.URL + "/manifest.json", "note": "teste"}, 201, &okAddon)
	if okAddon.Health.State != addons.HealthOnline || okAddon.Health.Status != 200 || okAddon.Health.StreamStatus != 200 ||
		okAddon.Health.StreamCount != 4 || okAddon.Health.Uptime != 100 || okAddon.Name != "Fake Add-on" || okAddon.Note != "teste" {
		t.Fatalf("healthy add-on = %+v", okAddon)
	}
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": flaky.URL}, 201, &flakyA)
	if flakyA.Health.State != addons.HealthDegraded || flakyA.Health.StreamStatus != http.StatusBadGateway {
		t.Fatalf("flaky add-on = %+v", flakyA.Health)
	}
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": broken.URL}, 422, nil)
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{"transportUrl": good.URL}, 409, nil)
	api.do("POST", "/api/superadmin/addons", sa, map[string]string{}, 400, nil)

	// Every user sees the system add-ons, without transport URLs.
	_, raw, _ := api.get("/api/addons/system", adm, 200)
	var pub struct {
		Addons []addons.PublicSystemAddon `json:"addons"`
	}
	if err := json.Unmarshal(raw, &pub); err != nil || len(pub.Addons) != 2 {
		t.Fatalf("public system add-ons = %s", raw)
	}
	if bytes.Contains(raw, []byte(good.URL)) || bytes.Contains(raw, []byte("transportUrl")) {
		t.Fatalf("public list leaks transport URLs: %s", raw)
	}

	// ...and they are active for the user (aggregation) without being part of
	// the personal collection, which the user manages.
	var mine struct {
		Addons []addons.Installed `json:"addons"`
	}
	api.do("GET", "/api/addons", adm, nil, 200, &mine)
	if len(mine.Addons) != 0 {
		t.Fatalf("personal collection = %+v", mine.Addons)
	}
	api.do("DELETE", "/api/addons/"+okAddon.Key, adm, nil, 404, nil) // not the user's to remove
	sr := getStreams(t, api, adm, "/api/streams/movie/tt0111161")
	if sr.count("HD · Legendado") != 1 || sr.Recommended == nil || sr.Recommended.Addon.Key == okAddon.Key || sr.Recommended.Addon.Name != "" || !sr.Recommended.Playable {
		t.Fatalf("streams from the system add-on: %+v", sr)
	}
	var cats struct {
		Catalogs []json.RawMessage `json:"catalogs"`
	}
	api.do("GET", "/api/catalogs", adm, nil, 200, &cats)
	if len(cats.Catalogs) == 0 {
		t.Fatal("system add-on catalogs missing")
	}

	// A personal copy of a system add-on is not queried twice.
	api.do("POST", "/api/addons", adm, map[string]string{"transportUrl": good.URL}, 201, nil)
	if sr = getStreams(t, api, adm, "/api/streams/movie/tt0111161"); sr.count("HD · Legendado") != 1 {
		t.Fatalf("system add-on queried twice: %+v", sr)
	}

	// Checks, summary and order.
	api.do("POST", "/api/superadmin/addons/"+okAddon.Key+"/check", sa, nil, 200, &okAddon)
	if okAddon.Health.ChecksTotal != 2 || okAddon.Health.ChecksOK != 2 {
		t.Fatalf("checks = %+v", okAddon.Health)
	}
	api.do("POST", "/api/superadmin/addons/check", sa, nil, 200, &list)
	if list.Summary.Total != 2 || list.Summary.Online != 1 || list.Summary.Degraded != 1 {
		t.Fatalf("summary = %+v", list.Summary)
	}
	api.do("PUT", "/api/superadmin/addons/order", sa, map[string]any{"keys": []string{flakyA.Key, okAddon.Key}}, 200, &list)
	if list.Addons[0].Key != flakyA.Key {
		t.Fatalf("order = %v", list.Addons)
	}
	api.do("PUT", "/api/superadmin/addons/order", sa, map[string]any{"keys": []string{}}, 400, nil)
	api.do("GET", "/api/superadmin/addons/nope", sa, nil, 404, nil)

	// Disable: gone for users. Re-configure with a broken URL: rejected.
	api.do("PATCH", "/api/superadmin/addons/"+flakyA.Key, sa, map[string]any{"enabled": false}, 200, nil)
	api.do("GET", "/api/addons/system", adm, nil, 200, &pub)
	if len(pub.Addons) != 1 {
		t.Fatalf("disabled add-on still public: %+v", pub.Addons)
	}
	api.do("PATCH", "/api/superadmin/addons/"+flakyA.Key, sa, map[string]any{"transportUrl": broken.URL}, 422, nil)
	api.do("DELETE", "/api/superadmin/addons/"+flakyA.Key, sa, nil, 204, nil)
	api.do("DELETE", "/api/superadmin/addons/"+flakyA.Key, sa, nil, 404, nil)

	// Cinemeta is protected.
	cine := &store.SystemAddon{Key: addons.KeyFor(good.URL + "/cinemeta/manifest.json"), TransportURL: good.URL + "/cinemeta/manifest.json", RegistryID: "cinemeta", Enabled: true}
	if err := api.store.InsertSystemAddon(ctx, cine); err != nil {
		t.Fatal(err)
	}
	api.do("DELETE", "/api/superadmin/addons/"+cine.Key, sa, nil, 409, nil)
	api.do("PATCH", "/api/superadmin/addons/"+cine.Key, sa, map[string]any{"enabled": false}, 409, nil)

	// Catalog status (the check itself probes the internet: not run here).
	var st map[string]any
	api.do("GET", "/api/superadmin/catalog/check", sa, nil, 200, &st)
	if st["running"] != false {
		t.Fatalf("catalog status = %v", st)
	}
	var reg struct {
		Total int `json:"total"`
	}
	api.do("GET", "/api/registry?category=tv&limit=200", adm, nil, 200, &reg)
	if reg.Total < 10 {
		t.Fatalf("live TV catalog has %d entries", reg.Total)
	}

	// The stack owns the super admin's e-mail, password and existence.
	api.do("PATCH", "/api/me", sa, map[string]string{"email": "outro@example.com"}, 409, nil)
	api.do("PATCH", "/api/me", sa, map[string]string{"name": "Root"}, 200, nil)
	api.do("PUT", "/api/me/password", sa, map[string]string{"currentPassword": "super-senha-123", "newPassword": "nova-senha-123"}, 409, nil)
	api.do("DELETE", "/api/me", sa, map[string]string{"password": "super-senha-123"}, 409, nil)
	api.do("PATCH", "/api/admin/users/"+root.User.ID, adm, map[string]any{"disabled": true}, 409, nil)
	api.do("DELETE", "/api/admin/users/"+root.User.ID, adm, nil, 409, nil)

	// Changing the password in the stack revokes the old sessions.
	_, res, err = api.auth.EnsureSuperAdmin(ctx, "root@example.com", "senha-nova-456")
	if err != nil || res.Created || !res.PasswordUpdated {
		t.Fatalf("password sync = %+v %v", res, err)
	}
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": root.RefreshToken}, 401, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 401, nil)
	api.do("GET", "/api/superadmin/addons", sa, nil, 401, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "senha-nova-456"}, 200, &root)
	sa = root.AccessToken
	if _, res, _ = api.auth.EnsureSuperAdmin(ctx, "root@example.com", "senha-nova-456"); res.PasswordUpdated || res.Created {
		t.Fatalf("idempotent boot changed something: %+v", res)
	}

	// Moving the role to another account: the old token loses access at once.
	if _, _, err := api.auth.EnsureSuperAdmin(ctx, "admin@example.com", "senha-forte-123"); err != nil {
		t.Fatal(err)
	}
	api.do("GET", "/api/superadmin/addons", sa, nil, 403, nil)
	var newRoot tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "admin@example.com", "password": "senha-forte-123"}, 200, &newRoot)
	api.do("GET", "/api/superadmin/addons", newRoot.AccessToken, nil, 200, nil)
}

func TestSeedSystemAddons(t *testing.T) {
	good, broken := fakeAddon(t), brokenAddon(t)
	api := newTestAPI(t, nil, true)
	ctx := context.Background()

	api.addons.SeedSystem(ctx, []string{good.URL + "/manifest.json", broken.URL + "/manifest.json", "nao-existe", ""})
	list, err := api.addons.ListSystem(ctx)
	if err != nil || len(list) != 2 {
		t.Fatalf("seeded = %+v %v", list, err)
	}
	if list[0].Manifest == nil || list[1].Manifest != nil || list[1].Health.State != addons.HealthUnknown {
		t.Fatalf("seed state = %+v", list)
	}
	// An add-on without a manifest is not active for users yet.
	if pub, _ := api.addons.PublicSystem(ctx); len(pub) != 1 {
		t.Fatalf("public = %+v", pub)
	}
	checked, err := api.addons.CheckAllSystem(ctx)
	if err != nil || checked[1].Health.State != addons.HealthOffline || checked[1].Health.Status != 500 || checked[0].Health.State != addons.HealthOnline {
		t.Fatalf("checked = %+v %v", checked, err)
	}

	// Seeding runs once: removed add-ons do not come back on the next boot.
	if err := api.addons.RemoveSystem(ctx, list[0].Key); err != nil {
		t.Fatal(err)
	}
	api.addons.SeedSystem(ctx, []string{good.URL + "/manifest.json"})
	if again, _ := api.addons.ListSystem(ctx); len(again) != 1 {
		t.Fatalf("seed ran twice: %+v", again)
	}
}
