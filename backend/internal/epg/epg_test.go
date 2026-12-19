package epg

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestNormalize(t *testing.T) {
	cases := map[string]string{
		"Globo SP HD":      "globo sp",
		"BR - SporTV 2":    "sportv 2",
		"TNT Séries":       "tnt series",
		"A&E":              "a e",
		"ESPN 4 FHD":       "espn 4",
		"  Discovery Kids": "discovery kids",
	}
	for in, want := range cases {
		if got := Normalize(in); got != want {
			t.Errorf("Normalize(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRefreshAndLookup(t *testing.T) {
	now := time.Date(2026, 12, 19, 20, 0, 0, 0, time.UTC)
	s := now.Unix()
	mux := http.NewServeMux()
	mux.HandleFunc("/guia.txt", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, "# comentário\nmeuguia\tGlobo SP\tGRD\nmeuguia\tSporTV\tSPO\nguiadetv\tsportv\tsportv\n")
	})
	mux.HandleFunc("/epg.json", func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintf(w, `{"v":1,"g":{"sportv":[[%d,%d,"Futebol","Final do campeonato 🌍 Brasil | 2026"]]},
			"m":{"GRD":[[%d,%d,"Jornal Nacional","Jornalismo"],[%d,%d,"Novela","Novela"],[%d,%d,"No Data",""]],
			"SPO":[[%d,%d,"Outro","Esporte"]]}}`,
			s-600, s+3000, s-1800, s+900, s+900, s+4500, s+4500, s+9000, s-600, s+3000)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	g := New(srv.URL, srv.Client(), nil)
	g.now = func() time.Time { return now }
	if err := g.Refresh(context.Background()); err != nil {
		t.Fatal(err)
	}
	cur, next := g.Now("Globo SP FHD")
	if cur == nil || cur.Title != "Jornal Nacional" || next == nil || next.Title != "Novela" {
		t.Fatalf("now/next = %+v / %+v", cur, next)
	}
	// guiadetv (with synopsis) wins over meuguia; the 🌍 tail is cut.
	cur, _ = g.Now("SporTV")
	if cur == nil || cur.Title != "Futebol" || cur.Description != "Final do campeonato" {
		t.Fatalf("sportv = %+v", cur)
	}
	if got := g.Schedule("globo sp", now, now.Add(3*time.Hour)); len(got) != 2 {
		t.Fatalf("schedule = %+v (no 'No Data')", got)
	}
	if g.Has("Canal Inexistente") || g.Status().Channels != 2 {
		t.Fatalf("status = %+v", g.Status())
	}
}

func TestPlaceholder(t *testing.T) {
	for _, s := range []string{"No Data", "Programação não disponível", "programacao nao disponivel", "Sem programação.", "TBA"} {
		if !placeholder(s) {
			t.Errorf("%q devia ser ignorado", s)
		}
	}
	for _, s := range []string{"Jornal Nacional", "Sem Censura", "Programação Especial"} {
		if placeholder(s) {
			t.Errorf("%q não devia ser ignorado", s)
		}
	}
}
