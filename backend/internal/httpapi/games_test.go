package httpapi

import (
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/epg"
)

func TestIsGame(t *testing.T) {
	at := time.Date(2026, 9, 7, 18, 0, 0, 0, time.UTC)
	cases := []struct {
		category, title, genre, synopsis string
		minutes                          int
		want                             bool
	}{
		{"esportes", "Flamengo x Palmeiras", "", "", 120, true},
		{"esportes", "Premier League: Arsenal vs. Chelsea", "", "", 120, true},
		{"esportes", "NBA: Lakers x Celtics", "", "", 150, true},
		{"esportes", "UFC 312: Du Plessis x Strickland", "", "", 180, true},
		{"esportes", "GP de Mônaco de Fórmula 1", "", "", 120, true},
		{"abertos", "Futebol: Brasil x Argentina", "", "", 120, true},
		{"abertos", "Corinthians x Santos", "", "Partida da 10ª rodada do Campeonato Brasileiro.", 120, true},
		{"outros", "Copa do Brasil - Bahia x Vitória", "", "", 120, true},
		{"filmes", "Batman vs Superman: A Origem da Justiça", "", "", 150, false},
		{"filmes", "Godzilla x Kong", "Ação", "", 120, false},
		{"abertos", "Freddy x Jason", "", "Dois monstros se enfrentam.", 100, false},
		{"esportes", "Flamengo x Palmeiras (VT)", "", "", 120, false},
		{"esportes", "Melhores momentos: Flamengo x Palmeiras", "", "", 60, false},
		{"esportes", "Flamengo x Palmeiras", "", "", 10, false},
		{"esportes", "SporTV News", "", "", 60, false},
		{"abertos", "Xuxa Especial", "", "", 60, false},
	}
	for _, c := range cases {
		p := epg.Program{Title: c.title, Category: c.genre, Description: c.synopsis, Start: at, End: at.Add(time.Duration(c.minutes) * time.Minute)}
		if got := isGame(c.category, &p); got != c.want {
			t.Errorf("isGame(%s, %q) = %v, want %v", c.category, c.title, got, c.want)
		}
	}
}

func signUp(api *testAPI, email string) string {
	api.t.Helper()
	var out tokenResp
	api.do("POST", "/api/auth/register", "", map[string]string{"email": email, "password": "senha-forte-123"}, http.StatusCreated, &out)
	return out.AccessToken
}

func TestReminderRoutes(t *testing.T) {
	api := newTestAPI(t, nil, true)
	tok := signUp(api, "avisos@example.com")
	other := signUp(api, "outra@example.com")

	start := time.Now().Add(2 * time.Hour).UTC().Truncate(time.Second)
	body := map[string]any{
		"channelType": "tv", "channelId": "canal:sportv", "channelName": "SporTV", "channelLogo": "javascript:alert(1)",
		"title": "Flamengo x Palmeiras", "start": start, "end": start.Add(2 * time.Hour),
	}
	type reminder struct {
		ID            int64     `json:"id"`
		ChannelLogo   string    `json:"channelLogo"`
		Start         time.Time `json:"start"`
		MinutesBefore int       `json:"minutesBefore"`
	}
	var one struct {
		Reminder reminder `json:"reminder"`
	}
	var all struct {
		Reminders []reminder `json:"reminders"`
	}
	api.do("PATCH", "/api/settings", tok, map[string]any{"tvReminderMinutes": 15}, http.StatusOK, nil)
	api.do("POST", "/api/tv/reminders", tok, body, http.StatusCreated, &one)
	api.do("POST", "/api/tv/reminders", tok, body, http.StatusCreated, nil) // twice is one
	if one.Reminder.ChannelLogo != "" || one.Reminder.MinutesBefore != 15 || !one.Reminder.Start.Equal(start) {
		t.Errorf("reminder: %+v", one.Reminder)
	}
	api.do("PATCH", "/api/settings", tok, map[string]any{"tvReminderMinutes": 5}, http.StatusOK, nil)
	api.do("GET", "/api/tv/reminders", tok, nil, http.StatusOK, &all)
	if len(all.Reminders) != 1 || all.Reminders[0].MinutesBefore != 5 {
		t.Fatalf("reminders: %+v", all.Reminders)
	}
	path := "/api/tv/reminders/" + strconv.FormatInt(one.Reminder.ID, 10)
	api.do("DELETE", path, other, nil, http.StatusNotFound, nil)
	api.do("DELETE", path, tok, nil, http.StatusNoContent, nil)
	api.do("DELETE", path, tok, nil, http.StatusNotFound, nil)

	body["start"], body["end"] = time.Now().Add(-time.Minute), time.Now().Add(time.Hour)
	api.do("POST", "/api/tv/reminders", tok, body, http.StatusConflict, nil)

	var info struct {
		Enabled   bool   `json:"enabled"`
		PublicKey string `json:"publicKey"`
	}
	api.do("GET", "/api/push", tok, nil, http.StatusOK, &info)
	if !info.Enabled || info.PublicKey == "" {
		t.Errorf("push: %+v", info)
	}
	api.do("POST", "/api/push/subscribe", tok, map[string]any{"endpoint": "https://10.0.0.1/x", "keys": map[string]string{"p256dh": "a", "auth": "b"}}, http.StatusBadRequest, nil)
	api.do("POST", "/api/push/test", tok, nil, http.StatusConflict, nil)
}
