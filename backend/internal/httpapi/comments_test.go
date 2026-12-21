package httpapi

import (
	"strings"
	"testing"
)

type commentsOut struct {
	Comments []struct {
		ID        int64  `json:"id"`
		Author    string `json:"author"`
		Text      string `json:"text"`
		Spoiler   bool   `json:"spoiler"`
		Mine      bool   `json:"mine"`
		CanDelete bool   `json:"canDelete"`
	} `json:"comments"`
	HasMore  bool `json:"hasMore"`
	Total    int  `json:"total"`
	Disabled bool `json:"disabled"`
}

func TestComments(t *testing.T) {
	addon := fakeAddon(t)
	api := newTestAPI(t, []string{addon.URL + "/manifest.json"}, true)
	var a, b tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-forte-123", "name": "Ana"}, 201, &a)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "beto@example.com", "password": "senha-forte-123", "name": "Beto"}, 201, &b)

	// Empty text, too long text.
	api.do("POST", "/api/comments/movie/tt1", a.AccessToken, map[string]any{"text": "   "}, 400, nil)
	api.do("POST", "/api/comments/movie/tt1", a.AccessToken, map[string]any{"text": strings.Repeat("a", 1001)}, 400, nil)

	var made struct {
		Comment struct {
			ID     int64  `json:"id"`
			Author string `json:"author"`
			Mine   bool   `json:"mine"`
		} `json:"comment"`
	}
	api.do("POST", "/api/comments/movie/tt1", a.AccessToken, map[string]any{"text": "  Que filme!  ", "spoiler": true}, 201, &made)
	if made.Comment.Author != "Ana" || !made.Comment.Mine || made.Comment.ID == 0 {
		t.Fatalf("made = %+v", made.Comment)
	}
	// Too fast: one comment every few seconds.
	api.do("POST", "/api/comments/movie/tt1", a.AccessToken, map[string]any{"text": "de novo"}, 429, nil)
	api.do("POST", "/api/comments/movie/tt1", b.AccessToken, map[string]any{"text": "Gostei"}, 201, nil)

	var list commentsOut
	api.do("GET", "/api/comments/movie/tt1", b.AccessToken, nil, 200, &list)
	if list.Total != 2 || len(list.Comments) != 2 || list.Comments[0].Text != "Gostei" || !list.Comments[0].Mine ||
		list.Comments[1].Mine || list.Comments[1].CanDelete || list.Comments[1].Text != "Que filme!" || !list.Comments[1].Spoiler {
		t.Fatalf("list = %+v", list)
	}
	// Other titles are separate.
	api.do("GET", "/api/comments/movie/tt2", b.AccessToken, nil, 200, &list)
	if list.Total != 0 || len(list.Comments) != 0 {
		t.Fatalf("tt2 = %+v", list)
	}
	// Only the author (or an admin) deletes.
	api.do("DELETE", "/api/comments/"+itoa(made.Comment.ID), b.AccessToken, nil, 404, nil)
	api.do("DELETE", "/api/comments/"+itoa(made.Comment.ID), a.AccessToken, nil, 204, nil)
	api.do("GET", "/api/comments/movie/tt1", a.AccessToken, nil, 200, &list)
	if list.Total != 1 {
		t.Fatalf("after delete = %+v", list)
	}

	// Kids profiles neither see nor write comments.
	var kid struct {
		Profile profileOut `json:"profile"`
	}
	api.do("POST", "/api/profiles", a.AccessToken, map[string]any{"name": "Bia", "kids": true, "maxAge": 12, "pin": "1234"}, 201, &kid)
	api.doAs(kid.Profile.ID, "GET", "/api/comments/movie/tt1", a.AccessToken, nil, 200, &list)
	if !list.Disabled || len(list.Comments) != 0 {
		t.Fatalf("kids = %+v", list)
	}
	api.doAs(kid.Profile.ID, "POST", "/api/comments/movie/tt1", a.AccessToken, map[string]any{"text": "oi"}, 403, nil)
}
