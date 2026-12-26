package phrase

import (
	"fmt"
	"time"
)

// ideas are phrases offered before anything is typed: they show that one can
// ask for more than a name. One of each kind a day, so they change every day.
var ideas = [][]string{
	{"Comédias dos anos 90", "Filmes de ação dos anos 80", "Filmes de terror dos anos 2000", "Romances dos anos 90", "Ficção científica dos anos 80", "Filmes clássicos"},
	{"Séries coreanas", "Filmes brasileiros", "Suspense na Netflix", "Filmes da Marvel", "Séries espanholas", "Animes", "Filmes da Pixar"},
	{"Filmes com Tom Hanks", "Filmes com Wagner Moura", "Filmes com Sandra Bullock", "Filmes com Denzel Washington", "Filmes com Fernanda Montenegro", "Filmes com Will Smith", "Filmes com Julia Roberts", "Filmes com Adam Sandler"},
	{"Parecidos com Matrix", "Parecidos com Interestelar", "Parecidos com Stranger Things", "Parecidos com Titanic", "Parecidos com Breaking Bad", "Parecidos com Harry Potter"},
	{"Filmes baseados em fatos reais", "Filmes de viagem no tempo", "Filmes de super-herói", "Filmes de assalto", "Filmes de tubarão", "Filmes de zumbi", "Filmes de sobrevivência"},
}

var kidsIdeas = []string{"Filmes da Pixar", "Filmes de dinossauro", "Filmes da Disney", "Filmes de princesa", "Filmes da DreamWorks", "Filmes de cachorro", "Filmes de pirata", "Filmes de animação"}

// ideasMax: how many are offered at a time.
const ideasMax = 5

// season is the idea that fits the date, if any.
func season(now time.Time, kids bool) string {
	d := int(now.Month())*100 + now.Day()
	switch {
	case d >= 1201 && d <= 1226:
		return "Filmes de Natal"
	case kids && d >= 1001 && d <= 1012:
		return "Filmes de animação"
	case kids:
		return ""
	case d >= 1227:
		return fmt.Sprintf("Os melhores filmes de %d", now.Year())
	case d <= 110:
		return fmt.Sprintf("Os melhores filmes de %d", now.Year()-1)
	case d >= 601 && d <= 612: // Dia dos Namorados
		return "Comédias românticas"
	case d >= 1015 && d <= 1101:
		return "Filmes de Halloween"
	}
	return ""
}

// Ideas are the phrases to offer on that day, the one of the season first. Parse understands all of them.
func Ideas(now time.Time, kids bool) []string {
	var out []string
	if s := season(now, kids); s != "" {
		out = append(out, s)
	}
	day := now.YearDay()
	if kids {
		for i := range kidsIdeas {
			if s := kidsIdeas[(day+i)%len(kidsIdeas)]; len(out) < ideasMax && (len(out) == 0 || s != out[0]) {
				out = append(out, s)
			}
		}
		return out
	}
	for i, l := range ideas {
		if len(out) < ideasMax {
			out = append(out, l[(day+i)%len(l)])
		}
	}
	return out
}
