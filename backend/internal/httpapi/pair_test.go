package httpapi

import (
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
)

type pairCodeResp struct {
	Code      string `json:"code"`
	Secret    string `json:"secret"`
	ExpiresIn int    `json:"expiresIn"`
}

// The whole path: the TV shows the code, the phone confirms it, the TV gets a
// session of that account, once.
func TestPairTV(t *testing.T) {
	api := newTestAPI(t, nil, true)
	var ana auth.TokenPair
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-da-ana-1", "name": "Ana"}, 201, &ana)

	var c pairCodeResp
	api.do("POST", "/api/auth/tv", "", nil, 201, &c)
	if len(c.Code) != pairCodeLen || c.Secret == "" || strings.Contains(c.Secret, c.Code) || c.ExpiresIn != 600 {
		t.Fatalf("code = %+v", c)
	}
	secret := map[string]string{"secret": c.Secret}
	api.do("POST", "/api/auth/tv/token", "", secret, 202, nil)
	api.do("POST", "/api/auth/tv/token", "", map[string]string{"secret": c.Code}, 410, nil) // the code is not the secret
	api.do("POST", "/api/auth/tv/token", "", map[string]string{}, 400, nil)

	// Only someone signed in sees and confirms it; "abc-def" works too.
	typed := strings.ToLower(c.Code[:3] + "-" + c.Code[3:])
	api.do("GET", "/api/auth/tv/"+typed, "", nil, 401, nil)
	api.do("POST", "/api/auth/tv/"+typed, "", map[string]bool{"allow": true}, 401, nil)
	var info struct {
		Code, Device string
		SameNetwork  bool
	}
	api.do("GET", "/api/auth/tv/"+typed, ana.AccessToken, nil, 200, &info)
	if info.Code != c.Code || info.Device == "" || !info.SameNetwork {
		t.Fatalf("info = %+v", info)
	}
	api.do("GET", "/api/auth/tv/XXXXXX", ana.AccessToken, nil, 404, nil)
	api.do("POST", "/api/auth/tv/"+typed, ana.AccessToken, map[string]bool{"allow": true}, 204, nil)
	api.do("POST", "/api/auth/tv/"+typed, ana.AccessToken, map[string]bool{"allow": true}, 404, nil) // once

	var tv auth.TokenPair
	api.do("POST", "/api/auth/tv/token", "", secret, 200, &tv)
	if tv.User == nil || tv.User.Email != "ana@example.com" || tv.RefreshToken == ana.RefreshToken {
		t.Fatalf("pair = %+v", tv)
	}
	api.do("GET", "/api/me", tv.AccessToken, nil, 200, nil)
	api.do("POST", "/api/auth/tv/token", "", secret, 410, nil) // once
}

func TestPairTVRefusedAndBlocked(t *testing.T) {
	api := newTestAPI(t, nil, true)
	var root, bia auth.TokenPair
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "admin@example.com", "password": "senha-forte-123"}, 201, &root)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "bia@example.com", "password": "senha-da-bia-1"}, 201, &bia)

	var c pairCodeResp
	api.do("POST", "/api/auth/tv", "", nil, 201, &c)
	api.do("POST", "/api/auth/tv/"+c.Code, bia.AccessToken, map[string]bool{"allow": false}, 204, nil)
	api.do("POST", "/api/auth/tv/token", "", map[string]string{"secret": c.Secret}, 403, nil)
	api.do("POST", "/api/auth/tv/token", "", map[string]string{"secret": c.Secret}, 410, nil)

	// An account blocked after the confirmation does not enter.
	api.do("POST", "/api/auth/tv", "", nil, 201, &c)
	api.do("POST", "/api/auth/tv/"+c.Code, bia.AccessToken, map[string]bool{"allow": true}, 204, nil)
	api.do("PATCH", "/api/admin/users/"+bia.User.ID, root.AccessToken, map[string]any{"disabled": true}, 200, nil)
	api.do("POST", "/api/auth/tv/token", "", map[string]string{"secret": c.Secret}, 403, nil)
}

func TestPairBookLimits(t *testing.T) {
	b := newPairBook()
	now := time.Now()
	b.now = func() time.Time { return now }
	first, firstSecret, _ := b.create("TV", "10.0.0.1")
	for i := 0; i < pairPerIP; i++ {
		now = now.Add(time.Second)
		if _, _, ok := b.create("TV", "10.0.0.1"); !ok {
			t.Fatal("refused")
		}
	}
	if len(b.byCode) != pairPerIP || len(b.bySecret) != pairPerIP {
		t.Fatalf("kept %d/%d", len(b.byCode), len(b.bySecret))
	}
	if _, ok := b.find(first); ok {
		t.Fatal("the oldest request of the address should have left")
	}
	if st, _ := b.collect(firstSecret); st != pairGone {
		t.Fatalf("state = %v", st)
	}
	// Expired: neither the phone nor the TV can use it, and it leaves the memory.
	code, secret, _ := b.create("TV", "10.0.0.2")
	now = now.Add(pairTTL + time.Second)
	if b.answer(code, "u1") {
		t.Fatal("confirmed after expiring")
	}
	if st, _ := b.collect(secret); st != pairGone {
		t.Fatalf("state = %v", st)
	}
	b.create("TV", "10.0.0.3")
	if len(b.byCode) != 1 {
		t.Fatalf("%d requests left", len(b.byCode))
	}
}
