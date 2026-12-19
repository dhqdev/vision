package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// doAs is do with the profile header of the device.
func (a *testAPI) doAs(profile, method, path, token string, body any, wantStatus int, out any) {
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
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set(ProfileHeader, profile)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		a.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != wantStatus {
		a.t.Fatalf("%s %s as %s: status %d, want %d; body: %s", method, path, profile, resp.StatusCode, wantStatus, raw)
	}
	if out != nil {
		if err := json.Unmarshal(raw, out); err != nil {
			a.t.Fatalf("decode: %v; body: %s", err, raw)
		}
	}
}

type profileOut struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar string `json:"avatar"`
	Kids   bool   `json:"kids"`
	MaxAge int    `json:"maxAge"`
	Main   bool   `json:"main"`
	HasPin bool   `json:"hasPin"`
}

func TestProfiles(t *testing.T) {
	addon := fakeAddon(t)
	api := newTestAPI(t, []string{addon.URL + "/manifest.json"}, true)
	var acc tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "familia@example.com", "password": "senha-forte-123", "name": "David Queiroz"}, 201, &acc)
	tok := acc.AccessToken

	// Every account starts with its main profile, named after the user.
	var list struct {
		Profiles []profileOut `json:"profiles"`
		Max      int          `json:"max"`
		Current  string       `json:"current"`
	}
	api.do("GET", "/api/profiles", tok, nil, 200, &list)
	if len(list.Profiles) != 1 || !list.Profiles[0].Main || list.Profiles[0].ID != acc.User.ID || list.Profiles[0].Name != "David Queiroz" || list.Max != 10 {
		t.Fatalf("profiles = %+v", list)
	}
	main := list.Profiles[0].ID

	// The main profile cannot be kids nor be deleted.
	api.do("PATCH", "/api/profiles/"+main, tok, map[string]any{"kids": true}, 400, nil)
	api.do("DELETE", "/api/profiles/"+main, tok, nil, 409, nil)

	// Validation.
	api.do("POST", "/api/profiles", tok, map[string]any{}, 400, nil)
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "   "}, 400, nil)
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Nome comprido demais para um perfil"}, 400, nil)
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Ana", "pin": "12a4"}, 400, nil)
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Ana", "kids": true, "maxAge": 11}, 400, nil)
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Ana", "avatar": "../x"}, 400, nil)

	var kid struct {
		Profile profileOut `json:"profile"`
	}
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "  Bia  ", "avatar": "animais/gato", "kids": true, "maxAge": 12, "pin": "4321"}, 201, &kid)
	if kid.Profile.Name != "Bia" || !kid.Profile.Kids || kid.Profile.MaxAge != 12 || !kid.Profile.HasPin || kid.Profile.Main {
		t.Fatalf("kid = %+v", kid.Profile)
	}
	kidID := kid.Profile.ID

	// PIN.
	api.do("POST", "/api/profiles/"+kidID+"/unlock", tok, map[string]string{"pin": "0000"}, 403, nil)
	api.do("POST", "/api/profiles/"+kidID+"/unlock", tok, map[string]string{"pin": "4321"}, 200, nil)
	api.do("POST", "/api/profiles/"+main+"/unlock", tok, map[string]string{"pin": ""}, 200, nil) // sem PIN: entra direto

	// Library, progress and searches are per profile.
	api.do("PUT", "/api/library/movie/tt0111161", tok, map[string]string{"name": "Um Sonho de Liberdade"}, 200, nil)
	var lib struct {
		Items []map[string]any `json:"items"`
	}
	api.doAs(kidID, "GET", "/api/library", tok, nil, 200, &lib)
	if len(lib.Items) != 0 {
		t.Fatalf("kid sees the main library: %+v", lib.Items)
	}
	api.doAs(main, "GET", "/api/library", tok, nil, 200, &lib)
	if len(lib.Items) != 1 {
		t.Fatalf("main library = %+v", lib.Items)
	}
	api.doAs(kidID, "POST", "/api/search/history", tok, map[string]string{"q": "desenho"}, 204, nil)
	var hist struct {
		History []string `json:"history"`
	}
	api.do("GET", "/api/search/history", tok, nil, 200, &hist)
	if len(hist.History) != 0 {
		t.Fatalf("main sees the kid's searches: %v", hist.History)
	}
	api.doAs(kidID, "GET", "/api/search/history", tok, nil, 200, &hist)
	if len(hist.History) != 1 || hist.History[0] != "desenho" {
		t.Fatalf("kid searches = %v", hist.History)
	}

	// Kids: Drama and Action are above 12, so the catalog row goes away;
	// raised to 14, both appear.
	var board struct {
		Rows []aggregator.CatalogRow `json:"rows"`
	}
	api.doAs(kidID, "GET", "/api/board", tok, nil, 200, &board)
	if len(board.Rows) != 0 {
		t.Fatalf("kids 12 board = %+v", board.Rows)
	}
	api.do("PATCH", "/api/profiles/"+kidID, tok, map[string]any{"maxAge": 14}, 200, nil)
	api.doAs(kidID, "GET", "/api/board", tok, nil, 200, &board)
	if len(board.Rows) != 1 || len(board.Rows[0].Items) != 2 {
		t.Fatalf("kids 14 board = %+v", board.Rows)
	}
	api.do("GET", "/api/board", tok, nil, 200, &board)
	if len(board.Rows) != 1 || len(board.Rows[0].Items) != 2 {
		t.Fatalf("main board = %+v", board.Rows)
	}

	// Removing the PIN and renaming.
	var upd struct {
		Profile profileOut `json:"profile"`
	}
	api.do("PATCH", "/api/profiles/"+kidID, tok, map[string]any{"pin": "", "name": "Bia Kids"}, 400, nil) // Kids precisa de PIN
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Sem PIN", "kids": true}, 400, nil)
	api.do("PATCH", "/api/profiles/"+kidID, tok, map[string]any{"kids": false, "pin": "", "name": "Bia Kids"}, 200, &upd)
	if upd.Profile.HasPin || upd.Profile.Kids || upd.Profile.Name != "Bia Kids" {
		t.Fatalf("updated = %+v", upd.Profile)
	}

	// Another account cannot touch these profiles; a foreign header falls back to its own main profile.
	var other tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "outra@example.com", "password": "senha-forte-123"}, 201, &other)
	api.do("PATCH", "/api/profiles/"+kidID, other.AccessToken, map[string]any{"name": "X"}, 404, nil)
	api.do("DELETE", "/api/profiles/"+kidID, other.AccessToken, nil, 404, nil)
	var otherList struct {
		Profiles []profileOut `json:"profiles"`
		Current  string       `json:"current"`
	}
	api.doAs(kidID, "GET", "/api/profiles", other.AccessToken, nil, 200, &otherList)
	if len(otherList.Profiles) != 1 || otherList.Profiles[0].Name != "outra" || otherList.Current != other.User.ID {
		t.Fatalf("other account = %+v", otherList)
	}

	// Up to 10 profiles.
	for i := 0; i < 8; i++ {
		api.do("POST", "/api/profiles", tok, map[string]any{"name": "P"}, 201, nil)
	}
	api.do("POST", "/api/profiles", tok, map[string]any{"name": "Demais"}, 409, nil)

	// Deleting a profile takes its library along.
	api.doAs(kidID, "PUT", "/api/library/movie/tt0133093", tok, map[string]string{"name": "Matrix"}, 200, nil)
	api.do("DELETE", "/api/profiles/"+kidID, tok, nil, 204, nil)
	api.do("DELETE", "/api/profiles/"+kidID, tok, nil, 404, nil)
	api.doAs(kidID, "GET", "/api/library", tok, nil, 200, &lib) // caiu no principal
	if len(lib.Items) != 1 {
		t.Fatalf("after delete = %+v", lib.Items)
	}
}

func TestKidsAllowed(t *testing.T) {
	m := func(typ string, g ...string) stremio.MetaPreview { return stremio.MetaPreview{Type: typ, Genres: g} }
	cases := []struct {
		m    stremio.MetaPreview
		age  int
		want bool
	}{
		{m("movie", "Animação", "Família"), 0, true},
		{m("movie", "Animation", "Comedy"), 0, false},
		{m("movie", "Animation", "Comedy"), 10, true},
		{m("movie", "Animação", "Terror"), 16, false},
		{m("movie"), 16, false},
		{m("movie", "Desconhecido"), 16, false},
		{m("tv", "Animação"), 16, false},
		{m("series", "Ação", "Aventura"), 12, false},
		{m("series", "Ação", "Aventura"), 14, true},
	}
	for _, c := range cases {
		if got := aggregator.KidsAllowed(c.m, c.age); got != c.want {
			t.Errorf("KidsAllowed(%v, %d) = %v, want %v", c.m.Genres, c.age, got, c.want)
		}
	}
}
