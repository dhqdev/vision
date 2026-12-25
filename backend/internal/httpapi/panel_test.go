package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
)

// doH is do with extra headers; it returns the raw body.
func (a *testAPI) doH(method, path, token string, headers map[string]string, body any, wantStatus int, out any) []byte {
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
	for k, v := range headers {
		req.Header.Set(k, v)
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
			a.t.Fatalf("decode %s: %v (%s)", path, err, raw)
		}
	}
	return raw
}

func TestPanelAccessPlaybackAndUsers(t *testing.T) {
	api := newTestAPI(t, nil, true)
	ctx := context.Background()
	if _, _, err := api.auth.EnsureSuperAdmin(ctx, "root@example.com", "super-senha-123"); err != nil {
		t.Fatal(err)
	}
	var root, ana tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-da-ana-1", "name": "Ana"}, 201, &ana)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "ana@example.com", "password": "errada-123"}, 401, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "ninguem@example.com", "password": "errada-123"}, 401, nil)

	// A regular account does not open the panel.
	api.do("GET", "/api/superadmin/overview", ana.AccessToken, nil, 403, nil)

	var logins struct {
		Logins []struct {
			Email  string `json:"email"`
			OK     bool   `json:"ok"`
			Reason string `json:"reason"`
		} `json:"logins"`
		FailuresByIP []ranked `json:"failuresByIP"`
	}
	api.do("GET", "/api/superadmin/logins?failed=1", root.AccessToken, nil, 200, &logins)
	if len(logins.Logins) != 2 || logins.Logins[0].Reason != "conta_inexistente" || logins.Logins[1].Reason != "senha_errada" {
		t.Fatalf("failed logins = %+v", logins.Logins)
	}
	if len(logins.FailuresByIP) != 1 || logins.FailuresByIP[0].Value != 2 {
		t.Fatalf("failures by ip = %+v", logins.FailuresByIP)
	}

	// The player reports while it plays.
	beat := map[string]any{"sessionId": "sessao-123456", "type": "movie", "id": "tt0133093", "name": "Matrix", "source": "torrent", "position": 10, "duration": 8000, "playing": true}
	api.do("POST", "/api/playback/heartbeat", ana.AccessToken, beat, 204, nil)
	api.do("POST", "/api/playback/heartbeat", ana.AccessToken, beat, 204, nil)
	// Another account cannot write in someone else's session.
	api.do("POST", "/api/playback/heartbeat", root.AccessToken, beat, 404, nil)

	var ov struct {
		Users       map[string]int `json:"users"`
		WatchingNow struct {
			Sessions int `json:"sessions"`
			Users    int `json:"users"`
		} `json:"watchingNow"`
		FailedLogins24h int `json:"failedLogins24h"`
	}
	api.do("GET", "/api/superadmin/overview", root.AccessToken, nil, 200, &ov)
	if ov.Users["total"] != 2 || ov.WatchingNow.Users != 1 || ov.FailedLogins24h != 2 {
		t.Fatalf("overview = %+v", ov)
	}

	var users struct {
		Users []panelUser `json:"users"`
	}
	api.do("GET", "/api/superadmin/users?filter=watching", root.AccessToken, nil, 200, &users)
	if len(users.Users) != 1 || users.Users[0].Email != "ana@example.com" || users.Users[0].Sessions != 1 {
		t.Fatalf("watching users = %+v", users.Users)
	}

	var detail struct {
		Playback []struct {
			Name string `json:"name"`
		} `json:"playback"`
		Logins   []any `json:"logins"`
		Watching bool  `json:"watching"`
		PerDay   []any `json:"perDay"`
	}
	api.do("GET", "/api/superadmin/users/"+ana.User.ID, root.AccessToken, nil, 200, &detail)
	if len(detail.Playback) != 1 || detail.Playback[0].Name != "Matrix" || !detail.Watching || len(detail.PerDay) != 30 || len(detail.Logins) != 2 {
		t.Fatalf("detail = %+v", detail)
	}

	// Ending the playback takes it out of "watching now".
	api.do("POST", "/api/playback/heartbeat", ana.AccessToken, map[string]any{"sessionId": "sessao-123456", "id": "tt0133093", "ended": true}, 204, nil)
	api.do("GET", "/api/superadmin/overview", root.AccessToken, nil, 200, &ov)
	if ov.WatchingNow.Sessions != 0 {
		t.Fatalf("still watching after end: %+v", ov.WatchingNow)
	}

	// Entering as the client: a session marked as opened by the admin.
	var as tokenResp
	api.do("POST", "/api/superadmin/users/"+ana.User.ID+"/impersonate", root.AccessToken, nil, 200, &as)
	if as.User.ID != ana.User.ID || as.AccessToken == "" {
		t.Fatalf("impersonate = %+v", as.User)
	}
	var sess struct {
		Sessions []struct {
			ID      string `json:"id"`
			ByAdmin bool   `json:"byAdmin"`
		} `json:"sessions"`
	}
	api.do("GET", "/api/superadmin/sessions?user="+ana.User.ID, root.AccessToken, nil, 200, &sess)
	if len(sess.Sessions) != 2 || !sess.Sessions[0].ByAdmin {
		t.Fatalf("sessions = %+v", sess.Sessions)
	}
	// Refreshing keeps it one session (same family, still marked).
	var refreshed tokenResp
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": as.RefreshToken}, 200, &refreshed)
	api.do("GET", "/api/superadmin/sessions?user="+ana.User.ID, root.AccessToken, nil, 200, &sess)
	if len(sess.Sessions) != 2 || !sess.Sessions[0].ByAdmin {
		t.Fatalf("sessions after refresh = %+v", sess.Sessions)
	}
	api.do("DELETE", "/api/superadmin/sessions/"+sess.Sessions[0].ID, root.AccessToken, nil, 204, nil)
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": refreshed.RefreshToken}, 401, nil)

	// Create, edit and block an account.
	var bia struct {
		ID string `json:"id"`
	}
	api.do("POST", "/api/superadmin/users", root.AccessToken, map[string]string{"email": "bia@example.com", "password": "senha-da-bia-1", "name": "Bia"}, 201, &bia)
	api.do("POST", "/api/superadmin/users", root.AccessToken, map[string]string{"email": "bia@example.com", "password": "senha-da-bia-1"}, 409, nil)
	api.do("PATCH", "/api/superadmin/users/"+bia.ID, root.AccessToken, map[string]any{"name": "Beatriz", "disabled": true}, 200, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "bia@example.com", "password": "senha-da-bia-1"}, 403, nil)
	api.do("PATCH", "/api/superadmin/users/"+bia.ID, root.AccessToken, map[string]any{"disabled": false, "password": "outra-senha-9"}, 200, nil)
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "bia@example.com", "password": "outra-senha-9"}, 200, nil)
	// The super admin is managed by the stack.
	api.do("PATCH", "/api/superadmin/users/"+root.User.ID, root.AccessToken, map[string]any{"disabled": true}, 409, nil)

	// Errors reported by the app.
	api.do("POST", "/api/errors", "", map[string]string{"message": "tela branca", "kind": "app", "path": "#/detail"}, 204, nil)
	api.do("POST", "/api/errors", ana.AccessToken, map[string]string{"message": "vídeo travou", "kind": "reproducao"}, 204, nil)
	var errs struct {
		Errors []struct {
			Kind    string `json:"kind"`
			Message string `json:"message"`
			Email   string `json:"email"`
		} `json:"errors"`
		Last24h map[string]int `json:"last24h"`
	}
	api.do("GET", "/api/superadmin/errors", root.AccessToken, nil, 200, &errs)
	if len(errs.Errors) != 2 || errs.Errors[0].Email != "ana@example.com" || errs.Last24h["app"] != 1 {
		t.Fatalf("errors = %+v", errs)
	}
	api.do("DELETE", "/api/superadmin/errors", root.AccessToken, nil, 204, nil)
	api.do("GET", "/api/superadmin/errors", root.AccessToken, nil, 200, &errs)
	if len(errs.Errors) != 0 {
		t.Fatalf("errors not cleared: %+v", errs.Errors)
	}

	var charts struct {
		Series []struct {
			Day     string `json:"day"`
			Signups int    `json:"signups"`
			Failed  int    `json:"failed"`
		} `json:"series"`
	}
	api.do("GET", "/api/superadmin/charts?days=7", root.AccessToken, nil, 200, &charts)
	if len(charts.Series) != 7 || charts.Series[6].Day != time.Now().UTC().Format("2006-01-02") || charts.Series[6].Signups != 3 || charts.Series[6].Failed < 3 {
		t.Fatalf("charts = %+v", charts.Series)
	}
	api.do("GET", "/api/superadmin/monitor", root.AccessToken, nil, 200, nil)
}

func TestPanelTwoFactor(t *testing.T) {
	api := newTestAPI(t, nil, true)
	ctx := context.Background()
	if _, _, err := api.auth.EnsureSuperAdmin(ctx, "root@example.com", "super-senha-123"); err != nil {
		t.Fatal(err)
	}
	var root tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)
	tok := root.AccessToken

	var st twoFAState
	api.do("GET", "/api/superadmin/2fa", tok, nil, 200, &st)
	if st.Active || st.Required {
		t.Fatalf("state = %+v", st)
	}
	var setup struct{ Secret, URI string }
	api.do("POST", "/api/superadmin/2fa/setup", tok, nil, 200, &setup)
	if !strings.HasPrefix(setup.URI, "otpauth://totp/Vision:root@example.com?") || len(setup.Secret) != 32 {
		t.Fatalf("setup = %+v", setup)
	}
	// Not active yet: the panel still opens.
	api.do("GET", "/api/superadmin/overview", tok, nil, 200, nil)
	api.do("POST", "/api/superadmin/2fa/enable", tok, map[string]string{"code": "000000"}, 400, nil)
	code, _ := auth.TOTPCode(setup.Secret, auth.TOTPStep(time.Now()))
	api.do("POST", "/api/superadmin/2fa/enable", tok, map[string]string{"code": code}, 200, &st)
	if !st.Active || !st.Verified || len(st.RecoveryCodes) != 10 || !strings.HasPrefix(st.Token, "p.") {
		t.Fatalf("enabled = %+v", st)
	}
	pass := st.Token
	codes := st.RecoveryCodes

	// Without the pass: 403 "2fa".
	raw := api.doH("GET", "/api/superadmin/overview", tok, nil, nil, 403, nil)
	if !strings.Contains(string(raw), `"2fa"`) {
		t.Fatalf("403 body = %s", raw)
	}
	api.doH("GET", "/api/superadmin/overview", tok, map[string]string{header2FA: "p.9999999999.abc"}, nil, 403, nil)
	api.doH("GET", "/api/superadmin/overview", tok, map[string]string{header2FA: pass}, nil, 200, nil)
	// The same code works only once.
	api.do("POST", "/api/superadmin/2fa/verify", tok, map[string]string{"code": code}, 400, nil)

	// A recovery code, remembering this device.
	api.do("POST", "/api/superadmin/2fa/verify", tok, map[string]any{"code": strings.ToUpper(codes[0]), "remember": true}, 200, &st)
	if !strings.HasPrefix(st.Token, "d.") || st.RecoveryLeft != 9 || len(st.Devices) != 1 || !st.Devices[0].Current {
		t.Fatalf("verify = %+v", st)
	}
	device := st.Token
	api.do("POST", "/api/superadmin/2fa/verify", tok, map[string]string{"code": codes[0]}, 400, nil)
	api.doH("GET", "/api/superadmin/users", tok, map[string]string{header2FA: device}, nil, 200, nil)
	api.doH("GET", "/api/superadmin/2fa", tok, map[string]string{header2FA: device}, nil, 200, &st)
	if !st.Verified || len(st.Devices) != 1 {
		t.Fatalf("state with device = %+v", st)
	}
	// Forgetting the devices voids the token.
	api.doH("DELETE", "/api/superadmin/2fa/devices", tok, map[string]string{header2FA: pass}, nil, 200, nil)
	api.doH("GET", "/api/superadmin/users", tok, map[string]string{header2FA: device}, nil, 403, nil)

	// Turning it off asks for a code.
	api.doH("POST", "/api/superadmin/2fa/disable", tok, map[string]string{header2FA: pass}, map[string]string{"code": "123"}, 400, nil)
	api.doH("POST", "/api/superadmin/2fa/disable", tok, map[string]string{header2FA: pass}, map[string]string{"code": codes[1]}, 200, &st)
	if st.Active {
		t.Fatalf("still active: %+v", st)
	}
	api.do("GET", "/api/superadmin/overview", tok, nil, 200, nil)

	// The stack can require it.
	api.cfg.Admin2FARequired = true
	raw = api.doH("GET", "/api/superadmin/overview", tok, nil, nil, 403, nil)
	if !strings.Contains(string(raw), "2fa_setup") {
		t.Fatalf("required body = %s", raw)
	}
}

func TestDeviceName(t *testing.T) {
	for ua, want := range map[string]string{
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1": "Safari no iPhone",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36":                             "Chrome no Windows",
		"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 EdgA/130.0":                     "Chrome no Android",
		"Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/94.0 Safari/537.36 WebAppManager":                       "TV LG",
		"Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/53.0 Safari/537.36 WebAppManager VisionTV-LG/1.1.0":     "Vision na TV LG",
		"Mozilla/5.0 (Unknown; Linux armv7l) AppleWebKit/537.1+ (KHTML, like Gecko) Safari/537.1+ LG Browser/6.00 LG NetCast.TV-2013":             "TV LG",
		"Mozilla/5.0 (X11; Linux armv7l) AppleWebKit/537.36 Chrome/76.0 Safari/537.36 OPR/46.0 OMI/4.20 VIDAA/5.0 (Hisense;SmartTV;55A6BG)":       "Smart TV",
		"Mozilla/5.0 (X11; FreeBSD; U; Viera; pt-BR) AppleWebKit/537.11 (KHTML, like Gecko) Viera/3.10.14 Chrome/23.0 Safari/537.11":              "Smart TV",
		"Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0/6.0 TV Safari/537.36":                               "TV Samsung",
		"Mozilla/5.0 (Linux; Android 11; AFTKA) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Safari/537.36 VisionTV/1":         "Vision na Android TV",
		"": "Navegador",
	} {
		if got := deviceName(ua); got != want {
			t.Errorf("deviceName(%q) = %q, want %q", ua, got, want)
		}
	}
}

// "Último acesso" and "contas ativas" count sign-up and every token refresh
// (someone who stays signed in is active), but not the super admin entering
// as the user.
func TestLastAccessCountsStayingSignedIn(t *testing.T) {
	api := newTestAPI(t, nil, true)
	ctx := context.Background()
	if _, _, err := api.auth.EnsureSuperAdmin(ctx, "root@example.com", "super-senha-123"); err != nil {
		t.Fatal(err)
	}
	var root, ana tokenResp
	api.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-senha-123"}, 200, &root)
	api.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "senha-da-ana-1", "name": "Ana"}, 201, &ana)
	last := func() time.Time {
		t.Helper()
		u, err := api.store.GetUserByID(ctx, ana.User.ID)
		if err != nil || u.LastLoginAt == nil {
			t.Fatalf("last access missing: %v", err)
		}
		return *u.LastLoginAt
	}
	signup := last()
	time.Sleep(5 * time.Millisecond)
	api.do("POST", "/api/auth/refresh", "", map[string]string{"refreshToken": ana.RefreshToken}, 200, nil)
	refreshed := last()
	if !refreshed.After(signup) {
		t.Fatalf("refresh did not mark the access: %v -> %v", signup, refreshed)
	}
	time.Sleep(5 * time.Millisecond)
	api.do("POST", "/api/superadmin/users/"+ana.User.ID+"/impersonate", root.AccessToken, nil, 200, nil)
	if got := last(); !got.Equal(refreshed) {
		t.Fatalf("entering as the user counted as her access: %v -> %v", refreshed, got)
	}
	var ov struct {
		Users struct {
			Active30d int `json:"active30d"`
		} `json:"users"`
	}
	api.do("GET", "/api/superadmin/overview", root.AccessToken, nil, 200, &ov)
	if ov.Users.Active30d != 2 {
		t.Fatalf("active accounts = %d, want 2", ov.Users.Active30d)
	}
}
