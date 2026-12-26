package aggregator

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func titlesFixture() (*Aggregator, []addons.Installed) {
	g := New(nil, time.Second, nil)
	addon := func(url string, cats ...stremio.Catalog) addons.Installed {
		return addons.Installed{TransportURL: url, Manifest: &stremio.Manifest{Catalogs: cats}}
	}
	movies, series := stremio.Catalog{Type: "movie", ID: "top"}, stremio.Catalog{Type: "series", ID: "top"}
	add := func(url, typ string, names ...string) {
		var l []stremio.MetaPreview
		for _, n := range names {
			var id, name, year string
			for i, p := range slices.Collect(splitBar(n)) {
				switch i {
				case 0:
					id = p
				case 1:
					name = p
				case 2:
					year = p
				}
			}
			l = append(l, stremio.MetaPreview{ID: id, Type: typ, Name: name, ReleaseInfo: stremio.FlexString(year), Genres: []string{"Animação"}})
		}
		g.titles.add(catalogKey(url, typ, "top"), "", l)
	}
	add("pt", "movie", "tt1|Vingadores: Ultimato|2019", "tt2|Homem-Aranha: Sem Volta para Casa|2021", "tt3|O Poderoso Chefão|1972", "tt4|Matrix|1999",
		"tt5|Matrix Resurrections|2021", "tt6|Velozes & Furiosos 10|2023", "tt7|Rocky II|1979", "tt8|Blade Runner 2049|2017", "tt9|O Filme da Minha Vida|2017",
		"tt10|A Verdade Nua|2010", "tt11|Dark Skies|2013", "tt12|Última Chamada|2011", "tt13|Interestelar|2014", "tt14|1917|2019")
	add("pt", "series", "tt20|Dark|2017–2020", "tt21|Breaking Bad|2008", "tt22|La Casa de Papel|2017", "tt23|The Last of Us|2023", "tt24|Lost|2004")
	add("en", "movie", "tt3|The Godfather|1972", "tt99|Segredo do Outro Add-on|2020")
	return g, []addons.Installed{addon("pt", movies, series)}
}

func splitBar(s string) func(func(string) bool) {
	return func(yield func(string) bool) {
		from := 0
		for i := 0; i <= len(s); i++ {
			if i == len(s) || s[i] == '|' {
				if !yield(s[from:i]) {
					return
				}
				from = i + 1
			}
		}
	}
}

func TestSuggest(t *testing.T) {
	g, list := titlesFixture()
	for _, c := range []struct{ q, first, corrected string }{
		{"v", "", ""},
		{"ving", "Vingadores: Ultimato", ""},
		{"vingadroes", "Vingadores: Ultimato", "vingadores"},
		{"vingadores ultimto", "Vingadores: Ultimato", "vingadores ultimato"},
		{"ultimato", "Vingadores: Ultimato", ""},
		{"homem aranha", "Homem-Aranha: Sem Volta para Casa", ""},
		{"homemaranha", "Homem-Aranha: Sem Volta para Casa", ""},
		{"poderoso chefao", "O Poderoso Chefão", ""},
		{"chefao poderoso", "O Poderoso Chefão", ""},
		{"o podreoso chefao", "O Poderoso Chefão", "o poderoso chefao"},
		{"matrix", "Matrix", ""},
		{"matrix 2021", "Matrix Resurrections", ""},
		{"velozes e furiosos", "Velozes & Furiosos 10", ""},
		{"rocky 2", "Rocky II", ""},
		{"blade runner 2049", "Blade Runner 2049", ""},
		{"1917", "1917", ""},
		{"o filme da minha vida", "O Filme da Minha Vida", ""},
		{"filme matrix", "Matrix", ""},
		{"dark", "Dark", ""},
		{"serie dark", "Dark", ""},
		{"filme dark", "Dark Skies", ""},
		{"braking bad", "Breaking Bad", "breaking bad"},
		{"breakingbad", "Breaking Bad", ""},
		{"casa de papel", "La Casa de Papel", ""},
		{"interestelar", "Interestelar", ""},
		{"interstelar", "Interestelar", "interestelar"},
		{"lost", "Lost", ""},
	} {
		items, corrected := g.Suggest(list, c.q, "", "", 10, nil)
		first := ""
		if len(items) > 0 {
			first = items[0].Name
		}
		if (c.first != "" && first != c.first) || corrected != c.corrected {
			t.Errorf("%q: first = %q, corrected = %q; want %q, %q", c.q, first, corrected, c.first, c.corrected)
		}
	}
	for _, q := range []string{"xyzabc", "segredo do outro", "godfather", "lots of fun", "!!!"} {
		if items, _ := g.Suggest(list, q, "", "", 10, nil); len(items) != 0 {
			t.Errorf("%q should find nothing, got %q", q, items[0].Name)
		}
	}
	// Another add-on calls it something else: found by both names, shown with the person's first one.
	both := append(slices.Clone(list), addons.Installed{TransportURL: "en", Manifest: &stremio.Manifest{Catalogs: []stremio.Catalog{{Type: "movie", ID: "top"}}}})
	if items, _ := g.Suggest(both, "godfather", "", "", 10, nil); len(items) != 1 || items[0].Name != "O Poderoso Chefão" {
		t.Errorf("godfather = %+v", items)
	}
	if items, _ := g.Suggest(list, "dark", "series", "", 10, nil); len(items) != 1 {
		t.Errorf("only series: %+v", items)
	}
	if items, _ := g.Suggest(list, "matrix", "", "", 10, func(stremio.MetaPreview) bool { return false }); len(items) != 0 {
		t.Errorf("kids filter ignored: %+v", items)
	}
}

func TestRankSearch(t *testing.T) {
	m := func(id, name string) stremio.MetaPreview {
		return stremio.MetaPreview{ID: id, Type: "movie", Name: name}
	}
	got := RankSearch([]string{"matrix"}, nil, false, []stremio.MetaPreview{m("1", "Um Hacker"), m("2", "Dentro da Matrix"), m("3", "Matrix Reloaded")}, []stremio.MetaPreview{m("4", "Matrix"), m("3", "Matrix Reloaded")})
	var names []string
	for _, x := range got {
		names = append(names, x.Name)
	}
	if want := []string{"Matrix", "Matrix Reloaded", "Dentro da Matrix"}; !slices.Equal(names, want) {
		t.Fatalf("order = %q, want %q", names, want)
	}
}

func TestTitlesIndexIsBounded(t *testing.T) {
	x := newTitleIndex()
	for p := range 5 {
		l := make([]stremio.MetaPreview, 10_000)
		for i := range l {
			l[i] = stremio.MetaPreview{ID: fmt.Sprintf("tt%d-%d", p, i), Type: "movie", Name: fmt.Sprintf("Filme %d %d", p, i)}
		}
		x.add("c", fmt.Sprint(p), l)
	}
	if n := len(x.titles); n > maxTitles || n < maxTitles/2 {
		t.Fatalf("titles = %d", n)
	}
	if x.titles[titleKey{"movie", "tt4-1"}] == nil {
		t.Fatal("the newest titles went away")
	}
}

func BenchmarkSuggest(b *testing.B) {
	g, list := titlesFixture()
	words := []string{"casa", "noite", "estrela", "segredo", "mundo", "guerra", "amor", "cidade", "perdido", "ultimo", "sombra", "viagem", "inverno", "caminho", "sangue", "destino"}
	l := make([]stremio.MetaPreview, 38_000)
	for i := range l {
		l[i] = stremio.MetaPreview{ID: fmt.Sprintf("tb%d", i), Type: "movie", Name: fmt.Sprintf("%s %s da %s %d", words[i%16], words[i/16%16], words[i/256%16], i)}
	}
	g.titles.add(catalogKey("pt", "movie", "top"), "b", l)
	for _, q := range []string{"seg", "vingadroes ultimto"} {
		b.Run(q, func(b *testing.B) {
			for range b.N {
				g.Suggest(list, q, "", "", 40, nil)
			}
		})
	}
}

// The same movie by its Portuguese and by its English name; what the add-ons
// answered just to answer something stays out.
func TestRankSearchBothLanguages(t *testing.T) {
	m := func(id, name, year string) stremio.MetaPreview {
		return stremio.MetaPreview{ID: id, Type: "movie", Name: name, ReleaseInfo: stremio.FlexString(year)}
	}
	popular := []stremio.MetaPreview{m("tt1", "Batman: A Queda do Morcego", "2026"), m("tt2", "O Poderoso Chefão", "1972")}
	refs := []Reference{{Meta: m("tt4276820", "Fome de Poder", "2017"), Names: []string{"Fome de Poder", "The Founder"}, TMDBID: 310307}}
	addon := append([]stremio.MetaPreview{m("tmdb:310307", "Fome de Poder", "2017"), m("tt4276820", "The Founder", "2016")}, popular...)
	for _, q := range []string{"fome de poder", "the founder", "founder", "fome poder"} {
		got := RankSearch([]string{q}, refs, true, addon)
		if len(got) != 1 || got[0].ID != "tt4276820" || got[0].Name != "Fome de Poder" {
			t.Errorf("%q = %+v", q, got)
		}
	}
	// Nothing matches: with TMDB's word, nothing is shown; without it, the add-ons' answer stays.
	if got := RankSearch([]string{"xyzabc"}, nil, true, popular); len(got) != 0 {
		t.Errorf("sure = %+v", got)
	}
	if got := RankSearch([]string{"keanu reeves"}, nil, false, popular); len(got) != 2 {
		t.Errorf("not sure = %+v", got)
	}
	// Anime add-ons answer with the Japanese name.
	if got := RankSearch([]string{"attack on titan"}, nil, true, append([]stremio.MetaPreview{m("kitsu:7442", "Shingeki no Kyojin", "2013")}, popular...)); len(got) != 1 {
		t.Errorf("anime = %+v", got)
	}
	// By a person: their titles, whatever the names.
	person := []Reference{{Meta: m("tt2", "O Poderoso Chefão", "1972"), Names: []string{"O Poderoso Chefão", "The Godfather"}, Person: true}}
	if got := RankSearch([]string{"al pacino"}, person, true, popular); len(got) != 1 || got[0].ID != "tt2" {
		t.Errorf("person = %+v", got)
	}
}

// "Comédias dos anos 90": the titles that fit, in the order they came, and
// nothing the add-ons answered just to answer something. "Natal" may be a name.
func TestRankSearchWishes(t *testing.T) {
	m := func(id, name string) stremio.MetaPreview {
		return stremio.MetaPreview{ID: id, Type: "movie", Name: name}
	}
	ids := func(l []stremio.MetaPreview) string {
		var out []string
		for _, x := range l {
			out = append(out, x.ID)
		}
		return strings.Join(out, " ")
	}
	refs := func(w Wish, l ...stremio.MetaPreview) (out []Reference) {
		for i, x := range l {
			out = append(out, Reference{Meta: x, Names: []string{x.Name}, TMDBID: i + 1, Wish: w})
		}
		return out
	}
	addon := []stremio.MetaPreview{m("tt90", "Popular Qualquer"), m("tt91", "Comédias"), m("tt92", "Comédias dos Anos 90"), m("tt2", "O Máskara")}
	if got := ids(RankSearch([]string{"comédias dos anos 90"}, refs(Wished, m("tt1", "Debi & Lóide"), m("tt2", "O Máskara"), m("tt3", "Uma Babá Quase Perfeita")), true, addon)); !strings.HasPrefix(got, "tt92 tt2 tt1 tt3") && !strings.HasPrefix(got, "tt92 tt1 tt2 tt3") || strings.Contains(got, "tt90") {
		t.Errorf("wished = %s", got)
	}
	addon = []stremio.MetaPreview{m("tt90", "Popular Qualquer"), m("tt91", "Um Natal Muito Louco"), m("tt92", "Natal")}
	if got := ids(RankSearch([]string{"natal"}, refs(MaybeWished, m("tt1", "Esqueceram de Mim"), m("tt91", "Um Natal Muito Louco")), true, addon)); got != "tt92 tt91 tt1" {
		t.Errorf("maybe wished = %s", got)
	}
}

func TestSuggestLearnsNames(t *testing.T) {
	g, list := titlesFixture()
	g.LearnNames("movie", "tt3", []string{"O Poderoso Chefão", "The Godfather"})
	for q, corrected := range map[string]string{"godf": "", "the godfather": "", "godfahter": "godfather"} {
		if items, c := g.Suggest(list, q, "", "", 10, nil); len(items) != 1 || items[0].Name != "O Poderoso Chefão" || c != corrected {
			t.Errorf("%q = %+v, %q", q, items, c)
		}
	}
}
