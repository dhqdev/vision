package httpapi

import "testing"

func TestTVCategories(t *testing.T) {
	cases := []struct {
		name   string
		genres []string
		want   string
	}{
		{"Globo SP HD", nil, "abertos"},
		{"SBT", nil, "abertos"},
		{"Band News", nil, "noticias"},
		{"Band Sports", nil, "esportes"},
		{"SporTV 2", nil, "esportes"},
		{"GloboNews", nil, "noticias"},
		{"Telecine Action", nil, "filmes"},
		{"TNT", nil, "filmes"},
		{"TNT Séries", nil, "series"},
		{"Cartoon Network", nil, "infantil"},
		{"Discovery Kids", nil, "infantil"},
		{"Discovery Channel", nil, "documentarios"},
		{"E!", nil, "variedades"},
		{"Pluto TV Crime", []string{"Drama"}, "series"},
		{"Canal Qualquer", []string{"News"}, "noticias"},
		{"Canal Qualquer", nil, "outros"},
	}
	for _, c := range cases {
		if got := categoryOf(c.name, c.genres); got != c.want {
			t.Errorf("categoryOf(%q, %v) = %q, want %q", c.name, c.genres, got, c.want)
		}
	}
}

func TestCleanChannelName(t *testing.T) {
	cases := map[string]string{
		"📺 CNN Brasil (1080p) [Not 24/7]": "CNN Brasil",
		"ISTV (Brazil) (720p)":            "ISTV",
		"Globo SP":                        "Globo SP",
		"⚽ ESPN 2":                        "ESPN 2",
	}
	for in, want := range cases {
		if got := cleanChannelName(in); got != want {
			t.Errorf("clean(%q) = %q, want %q", in, got, want)
		}
	}
}
