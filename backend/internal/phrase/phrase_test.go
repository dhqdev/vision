package phrase

import (
	"reflect"
	"slices"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 25, 18, 0, 0, 0, time.UTC)

func TestParse(t *testing.T) {
	for _, x := range []struct {
		in   string
		want Wish
		text string
	}{
		{"comédia dos anos 90", Wish{Genres: []string{"comedy"}, From: 1990, To: 1999, Clear: true}, "Comédias dos anos 90"},
		{"filmes de terror de 2023", Wish{Kind: Movie, Genres: []string{"horror"}, From: 2023, To: 2023, Clear: true}, "Filmes de terror de 2023"},
		{"terror 2023", Wish{Genres: []string{"horror"}, From: 2023, To: 2023, Clear: true}, "Filmes e séries de terror de 2023"},
		{"séries coreanas", Wish{Kind: Series, Country: "KR", Clear: true}, "Séries coreanas"},
		{"doramas de romance", Wish{Kind: Series, Country: "KR", Genres: []string{"romance"}, Clear: true}, "Séries coreanas de romance"},
		{"Filmes de Natal", Wish{Kind: Movie, Theme: "christmas", Clear: true}, "Filmes de Natal"},
		{"natal", Wish{Theme: "christmas"}, "Filmes e séries de Natal"},
		{"quero ver um filme de ação", Wish{Kind: Movie, Genres: []string{"action"}, Clear: true}, "Filmes de ação"},
		{"melhores filmes brasileiros de comédia", Wish{Kind: Movie, Genres: []string{"comedy"}, Country: "BR", Order: Best, Clear: true}, "Os melhores filmes brasileiros de comédia"},
		{"séries da Netflix", Wish{Kind: Series, Service: 8, Clear: true}, "Séries na Netflix"},
		{"filmes da marvel", Wish{Kind: Movie, Studio: "marvel", Clear: true}, "Filmes da Marvel"},
		{"comédia romântica", Wish{Genres: []string{"comedy", "romance"}}, "Comédias românticas"},
		{"ficção científica anos 80", Wish{Genres: []string{"scifi"}, From: 1980, To: 1989, Clear: true}, "Filmes e séries de ficção científica dos anos 80"},
		{"filmes de 1990 a 1995", Wish{Kind: Movie, From: 1990, To: 1995, Clear: true}, "Filmes de 1990 a 1995"},
		{"filmes dos anos 2000", Wish{Kind: Movie, From: 2000, To: 2009, Clear: true}, "Filmes dos anos 2000"},
		{"filmes a partir de 2020", Wish{Kind: Movie, From: 2020, Clear: true}, "Filmes desde 2020"},
		{"filme curto de suspense", Wish{Kind: Movie, Genres: []string{"thriller"}, Short: true, Clear: true}, "Filmes curtos de suspense"},
		{"lançamentos", Wish{Order: New}, "Filmes e séries novos"},
		{"filmes antigos", Wish{Kind: Movie, To: classicsUntil, Order: Best, Clear: true}, "Filmes clássicos"},
		{"filmes e séries de zumbi", Wish{Theme: "zombie", Clear: true}, "Filmes e séries de zumbi"},
		{"filmes", Wish{Kind: Movie, Clear: true}, "Filmes"},
		{"animes de luta", Wish{Genres: []string{"animation", "action"}, Country: "JP", Clear: true}, "Animes de ação"},
		{"filme de viagem no tempo", Wish{Kind: Movie, Theme: "timetravel", Clear: true}, "Filmes de viagem no tempo"},
		{"filmes baseados em fatos reais", Wish{Kind: Movie, Theme: "truestory", Clear: true}, "Filmes baseados em fatos reais"},
		{"filme infantil", Wish{Kind: Movie, Genres: []string{"kids"}, Clear: true}, "Filmes infantis"},
		// A name in the phrase.
		{"filmes com Wagner Moura", Wish{Kind: Movie, Name: "Wagner Moura", Who: true, Sure: true, Clear: true}, "Filmes com Wagner Moura"},
		{"filmes do Adam Sandler", Wish{Kind: Movie, Name: "Adam Sandler", Sure: true, Clear: true}, "Filmes com Adam Sandler"},
		{"comédias com Adam Sandler dos anos 90", Wish{Genres: []string{"comedy"}, From: 1990, To: 1999, Name: "Adam Sandler", Who: true, Sure: true, Clear: true}, "Comédias dos anos 90 com Adam Sandler"},
		{"filme do Homem-Aranha", Wish{Kind: Movie, Name: "Homem Aranha", Sure: true}, "Filmes com Homem Aranha"},
		{"filme 1917", Wish{Kind: Movie, Name: "1917", Sure: true}, "Filmes com 1917"},
		{"assistir filme o senhor dos anéis", Wish{Kind: Movie, Name: "senhor dos anéis", Sure: true}, "Filmes com senhor dos anéis"},
		{"filmes parecidos com Matrix", Wish{Kind: Movie, Name: "Matrix", Like: true, Sure: true, Clear: true}, "Parecidos com Matrix"},
		{"tipo guerra nas estrelas", Wish{Name: "guerra nas estrelas", Like: true, Sure: true}, "Parecidos com guerra nas estrelas"},
		// Typos and words not finished yet.
		{"commedia dos anos 90", Wish{Genres: []string{"comedy"}, From: 1990, To: 1999, Clear: true}, "Comédias dos anos 90"},
		{"filmes de terr", Wish{Kind: Movie, Genres: []string{"horror"}, Clear: true}, "Filmes de terror"},
		{"filmes brasil", Wish{Kind: Movie, Country: "BR", Clear: true}, "Filmes brasileiros"},
	} {
		got, ok := Parse(x.in, now)
		if !ok || !reflect.DeepEqual(got, x.want) {
			t.Errorf("Parse(%q) = %+v, %v; want %+v", x.in, got, ok, x.want)
			continue
		}
		if s := got.Text(); s != x.text {
			t.Errorf("Text of %q = %q; want %q", x.in, s, x.text)
		}
	}
}

func TestParseNames(t *testing.T) {
	// Titles and people: nothing in the words says that they are a request.
	for _, s := range []string{"matrix", "Wagner Moura", "1917", "2012", "batman", "o poderoso chefão", "", "de", "filme", "velozes e furiosos 5", "la la land", "dona flor e seus dois maridos"} {
		if w, ok := Parse(s, now); ok {
			t.Errorf("Parse(%q) = %+v; want just a name", s, w)
		}
	}
	// Titles with a word that also asks for something: never clear, so the name is searched first.
	for _, s := range []string{"guerra nas estrelas", "guerra mundial z", "o exorcista", "piratas do caribe", "tubarão", "amor à segunda vista", "natal sangrento", "a bruxa de blair"} {
		if w, ok := Parse(s, now); ok && (w.Clear || w.Sure) {
			t.Errorf("Parse(%q) = %+v; want it unclear", s, w)
		}
	}
}

// What the search shows it understood is understood again: it is what goes back to the box.
func TestTextGoesBack(t *testing.T) {
	check := func(w Wish) {
		t.Helper()
		got, ok := Parse(w.Text(), now)
		if got.Clear = false; !ok || !reflect.DeepEqual(got, w) {
			t.Errorf("%q came back as %+v; want %+v", w.Text(), got, w)
		}
	}
	for _, kind := range []string{"", Movie, Series} {
		for _, g := range genres {
			if (g.key != "soap" && g.key != "reality") || kind == Series {
				check(Wish{Kind: kind, Genres: []string{g.key}})
			}
		}
		for _, c := range countries {
			check(Wish{Kind: kind, Country: c.code})
		}
		for _, x := range themes {
			check(Wish{Kind: kind, Theme: x.key})
		}
		for _, x := range studios {
			check(Wish{Kind: kind, Studio: x.key})
		}
		for _, x := range services {
			check(Wish{Kind: kind, Service: x.id})
		}
		for _, o := range []string{Best, New, Popular} {
			check(Wish{Kind: kind, Order: o, Genres: []string{"horror"}, From: 1990, To: 1999})
		}
	}
}

func TestSuggest(t *testing.T) {
	for _, x := range []struct {
		in   string
		want []string
	}{
		{"filmes de te", []string{"Filmes de terror", "Filmes de catástrofe", "Filmes de escola"}},
		{"com", []string{"Comédias", "Filmes e séries de comida", "Comédias românticas"}},
		{"séries co", []string{"Séries de comédia", "Séries coreanas", "Séries colombianas"}},
		{"filmes de c", []string{"Filmes de comédia", "Filmes de crime", "Filmes infantis"}},
		{"filmes de", []string{"Filmes de comédia", "Filmes de terror", "Filmes novos"}},
		{"filmes de terror", []string{"Filmes novos de terror", "Filmes de terror dos anos 90", "Os melhores filmes de terror"}},
		{"terror", []string{"Filmes de terror", "Séries de terror", "Filmes e séries novos de terror"}},
		{"filmes de 1994", []string{"Filmes de comédia de 1994", "Filmes de terror de 1994", "Os melhores filmes de 1994"}},
		{"filmes parecidos com", nil},
		{"os melhores animes", []string{"Os melhores animes na Netflix"}},
		{"matrix re", nil},
		{"x", nil},
		{"", nil},
	} {
		got := Suggest(x.in, now, 3)
		if len(x.want) > 0 && !reflect.DeepEqual(got, x.want) || len(x.want) == 0 && len(got) > 0 {
			t.Errorf("Suggest(%q) = %q; want %q", x.in, got, x.want)
		}
	}
}

// The more precise phrases are understood too, and as they are written.
func TestFurther(t *testing.T) {
	for _, s := range []string{"filmes", "séries", "terror", "filmes de natal", "animes", "filmes da pixar", "séries coreanas", "filmes novos", "filmes clássicos", "filmes na netflix", "filmes dos anos 80", "novelas", "doramas", "reality shows", "séries históricas", "filme musical", "desenhos", "comédias dos anos 90", "comédias românticas", "melhores animações japonesas"} {
		got := Suggest(s, now, 8)
		if len(got) == 0 {
			t.Errorf("%q: nothing more precise", s)
		}
		for _, x := range got {
			if w, ok := Parse(x, now); !ok || w.Name != "" || w.Text() != x {
				t.Errorf("%q → %q came back as %q", s, x, w.Text())
			}
		}
	}
	want := []string{"Filmes de comédia dos anos 90", "Séries de comédia dos anos 90", "As melhores comédias dos anos 90", "Comédias dos anos 90 na Netflix"}
	if got := Suggest("comedias dos anos 90", now, 4); !slices.Equal(got, want) {
		t.Errorf("comedies = %q; want %q", got, want)
	}
}

// Every idea offered is a request that Parse understands, whatever the day.
func TestIdeas(t *testing.T) {
	if got := Ideas(now, false); len(got) != ideasMax || got[0] != "Filmes de Natal" {
		t.Errorf("Christmas = %q", got)
	}
	if got := Ideas(time.Date(2027, 1, 3, 0, 0, 0, 0, time.UTC), false); got[0] != "Os melhores filmes de 2026" {
		t.Errorf("new year = %q", got)
	}
	for _, kids := range []bool{false, true} {
		for d := time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC); d.Year() == 2026; d = d.AddDate(0, 0, 1) {
			got := Ideas(d, kids)
			if len(got) != ideasMax {
				t.Fatalf("%s: %q", d.Format(time.DateOnly), got)
			}
			seen := map[string]bool{}
			for _, s := range got {
				w, ok := Parse(s, d)
				if !ok || seen[s] || (w.Name == "" && !w.asksSomething()) || (w.Name != "" && !w.Like && !w.Who) {
					t.Fatalf("%s: %q = %+v, %v (of %q)", d.Format(time.DateOnly), s, w, ok, got)
				}
				seen[s] = true
			}
		}
	}
}
