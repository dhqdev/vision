package aggregator

import (
	"strings"

	"golang.org/x/text/unicode/norm"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

// Perfil Kids. Os catálogos dos add-ons não trazem classificação indicativa,
// então o filtro vai pelos gêneros: cada faixa etária libera mais gêneros, e
// alguns nunca aparecem. Título sem gênero fica de fora, e TV ao vivo também
// (os canais não têm como ser conferidos).

// kidsGenres: the minimum age at which each genre is allowed (pt-BR and English).
var kidsGenres = map[string]int{
	"animacao": 0, "animation": 0, "familia": 0, "family": 0, "kids": 0, "infantil": 0,
	"children": 0, "kids & family": 0, "anime": 10,
	"aventura": 10, "adventure": 10, "fantasia": 10, "fantasy": 10, "comedia": 10, "comedy": 10,
	"musical": 10, "musica": 10, "music": 10,
	"ficcao cientifica": 12, "sci-fi": 12, "science fiction": 12, "sci-fi & fantasy": 12,
	"misterio": 12, "mystery": 12, "documentario": 12, "documentary": 12, "esporte": 12, "sport": 12,
	"action & adventure": 12, "historia": 12, "history": 12, "reality": 12, "reality-tv": 12,
	"acao": 14, "action": 14, "drama": 14, "romance": 14, "biografia": 14, "biography": 14,
	"crime": 16, "suspense": 16, "thriller": 16, "guerra": 16, "war": 16, "war & politics": 16,
	"faroeste": 16, "western": 16,
}

// kidsNever: genres a kids profile never sees, whatever else the title has.
var kidsNever = map[string]bool{
	"terror": true, "horror": true, "adulto": true, "adult": true, "erotico": true, "erotic": true,
	"hentai": true, "ecchi": true, "porn": true, "xxx": true,
}

func plainGenre(g string) string {
	var b strings.Builder
	for _, r := range norm.NFD.String(strings.ToLower(strings.TrimSpace(g))) {
		if r >= 0x300 && r <= 0x36f { // marcas de acento
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

// KidsAllowed reports whether a kids profile up to maxAge may see the title:
// it needs at least one genre, all of them allowed at that age.
func KidsAllowed(m stremio.MetaPreview, maxAge int) bool {
	if m.Type == "tv" || m.Type == "channel" || len(m.Genres) == 0 {
		return false
	}
	known := false
	for _, g := range m.Genres {
		p := plainGenre(g)
		if kidsNever[p] {
			return false
		}
		age, ok := kidsGenres[p]
		if !ok {
			continue
		}
		if age > maxAge {
			return false
		}
		known = true
	}
	return known
}

// KidsItems keeps what a kids profile may see.
func KidsItems(items []stremio.MetaPreview, maxAge int) []stremio.MetaPreview {
	out := make([]stremio.MetaPreview, 0, len(items))
	for _, m := range items {
		if KidsAllowed(m, maxAge) {
			out = append(out, m)
		}
	}
	return out
}

// KidsRows filters every row for a kids profile; live TV rows and rows left
// empty go away (still-loading rows stay, to be asked for again).
func KidsRows(rows []CatalogRow, maxAge int) []CatalogRow {
	out := make([]CatalogRow, 0, len(rows))
	for _, r := range rows {
		if r.Section == SectionTV {
			continue
		}
		r.Items = KidsItems(r.Items, maxAge)
		if len(r.Items) == 0 && !r.Pending {
			continue
		}
		out = append(out, r)
	}
	return out
}
