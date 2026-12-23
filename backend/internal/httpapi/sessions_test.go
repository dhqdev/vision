package httpapi

import (
	"context"
	"testing"
	"time"
)

// The access token lasts an hour on its own. Suspending or deleting the account,
// or ending its sessions, has to take the app down now, not when it expires.
func TestEndedSessionLosesAccessAtOnce(t *testing.T) {
	api := newTestAPI(t, nil, true)
	if _, _, err := api.auth.EnsureSuperAdmin(context.Background(), "root@example.com", "super-senha-123"); err != nil {
		t.Fatal(err)
	}
	var root tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)

	entrar := func(email, senha string) (out tokenResp) {
		t.Helper()
		api.do("POST", "/api/auth/login", "", map[string]string{"email": email, "password": senha}, 200, &out)
		return out
	}
	criar := func(email string) (out tokenResp) {
		t.Helper()
		api.do("POST", "/api/auth/register", "", map[string]string{"email": email, "password": "senha-da-pessoa-1", "name": "Pessoa"}, 201, &out)
		return out
	}
	abre := func(tok string, want int) {
		t.Helper()
		api.do("GET", "/api/me", tok, nil, want, nil)
		api.do("GET", "/api/library", tok, nil, want, nil)
	}
	progresso := map[string]any{"timeOffset": 1000, "duration": 90000, "name": "Filme"}

	// Suspended: every device out at once, and back in after being reactivated.
	ana := criar("ana@example.com")
	abre(ana.AccessToken, 200)
	api.do("PATCH", "/api/superadmin/users/"+ana.User.ID, root.AccessToken, map[string]any{"disabled": true}, 200, nil)
	abre(ana.AccessToken, 401)
	api.do("POST", "/api/library/movie/tt1/progress", ana.AccessToken, progresso, 401, nil)
	api.do("PATCH", "/api/superadmin/users/"+ana.User.ID, root.AccessToken, map[string]any{"disabled": false}, 200, nil)
	abre(ana.AccessToken, 401) // that session was ended
	abre(entrar("ana@example.com", "senha-da-pessoa-1").AccessToken, 200)

	// Deleted: 401, never a 500 for writing about someone who is gone.
	bia := criar("bia@example.com")
	api.do("DELETE", "/api/superadmin/users/"+bia.User.ID, root.AccessToken, nil, 204, nil)
	abre(bia.AccessToken, 401)
	api.do("POST", "/api/library/movie/tt1/progress", bia.AccessToken, progresso, 401, nil)

	// "Disconnect every device" and a new password: the others leave, the one in use stays.
	caio := criar("caio@example.com")
	api.do("POST", "/api/superadmin/users/"+caio.User.ID+"/sessions/revoke", root.AccessToken, nil, 204, nil)
	abre(caio.AccessToken, 401)
	tv, celular := entrar("caio@example.com", "senha-da-pessoa-1"), entrar("caio@example.com", "senha-da-pessoa-1")
	var novo tokenResp
	api.do("PUT", "/api/me/password", celular.AccessToken, map[string]string{"currentPassword": "senha-da-pessoa-1", "newPassword": "senha-nova-da-pessoa"}, 200, &novo)
	abre(tv.AccessToken, 401)
	abre(novo.AccessToken, 200)

	// Signing out of one device leaves the others alone.
	outro := entrar("caio@example.com", "senha-nova-da-pessoa")
	api.do("POST", "/api/auth/logout", "", map[string]string{"refreshToken": outro.RefreshToken}, 204, nil)
	abre(outro.AccessToken, 401)
	abre(novo.AccessToken, 200)
	abre(root.AccessToken, 200)
}

// Renewing the session is not ending it: what the device asked for with the
// previous token, still on its way, keeps working.
func TestRenewingKeepsThePreviousAccessToken(t *testing.T) {
	api := newTestAPI(t, nil, true)
	var ana tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-da-ana-1", "name": "Ana"}, 201, &ana)
	parar := make(chan struct{})
	pronto := make(chan int)
	go func() {
		recusados := 0
		for {
			select {
			case <-parar:
				pronto <- recusados
				return
			default:
			}
			if ok, err := api.store.SessionActive(context.Background(), ana.User.ID, sessionOf(t, api, ana.AccessToken)); err != nil || !ok {
				recusados++
			}
		}
	}()
	atual := ana
	for range 20 {
		var nova tokenResp
		api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": atual.RefreshToken}, 200, &nova)
		atual = nova
		time.Sleep(time.Millisecond)
	}
	close(parar)
	if n := <-pronto; n > 0 {
		t.Fatalf("the session looked ended %d times while it was being renewed", n)
	}
	api.do("GET", "/api/me", ana.AccessToken, nil, 200, nil)
	api.do("GET", "/api/me", atual.AccessToken, nil, 200, nil)
}

func sessionOf(t *testing.T, api *testAPI, tok string) string {
	c, err := api.auth.ParseAccess(tok)
	if err != nil || c.Session == "" {
		t.Errorf("the access token does not say which session it belongs to: %v", err)
		return ""
	}
	return c.Session
}
