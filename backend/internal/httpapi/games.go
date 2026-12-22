package httpapi

import (
	"net/http"
	"regexp"
	"slices"
	"sort"
	"time"

	"github.com/dhqdev/vision/backend/internal/epg"
)

// tvGame is a game (or another live sports event) of the program guide.
type tvGame struct {
	Title       string        `json:"title"`
	Start       time.Time     `json:"start"`
	End         time.Time     `json:"end"`
	Description string        `json:"description,omitempty"`
	Channels    []gameChannel `json:"channels"` // the first is the one opened
}

type gameChannel struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	Name string `json:"name"`
	Logo string `json:"logo,omitempty"`
}

var (
	// "Flamengo x Palmeiras", "Lakers vs. Celtics".
	reVersus = regexp.MustCompile(`(?i)[\p{L}\p{N}.)]\s+(x|×|vs\.?|versus)\s+[\p{L}\p{N}]`)
	// Words that say it is a competition, in any channel.
	reSport = regexp.MustCompile(`(?i)\b(futebol|futsal|campeonato|brasileir[aã]o|copa|libertadores|sul-americana|s[eé]rie [abcd]|rodada|premier league|champions|la ?liga|bundesliga|serie a|ligue 1|estadual|paulist[aã]o|carioca|mineiro|ga[uú]ch[aã]o|eliminat[oó]rias|amistoso|nba|nbb|nfl|nhl|mlb|v[oô]lei|superliga|basquete|t[eê]nis|handebol|rugby|ufc|mma|boxe|f[oó]rmula|motogp|stock car)`)
	// Live events that are not "one side x the other": races and fights.
	reEvent = regexp.MustCompile(`(?i)(\bufc \d+|\bufc fight night|\bgp d[aeo]s?\b|grande pr[eê]mio|\b(corrida|largada|treino classificat[oó]rio|classifica[cç][aã]o|sprint)\b.*\b(f1|f[oó]rmula|motogp|stock)|\b(f1|f[oó]rmula 1|motogp|stock car)\b.*\b(corrida|classifica[cç][aã]o|sprint|etapa))`)
	// Not live: reruns and highlights.
	reRerun = regexp.MustCompile(`(?i)(\bvt\b|\breprise|\breapresenta|melhores momentos|\bcompacto\b|\bhist[oó]ricos?\b|\bgols d|p[oó]s[- ]jogo|pr[eé][- ]jogo)`)
)

// isGame tells a live game from the rest of the schedule. "Batman vs
// Superman" on a film channel is not one: outside the sports channels, the
// title, the genre or the synopsis has to name a competition.
func isGame(category string, p *epg.Program) bool {
	if reRerun.MatchString(p.Title) || p.End.Sub(p.Start) < 40*time.Minute {
		return false
	}
	sports := category == "esportes"
	if reEvent.MatchString(p.Title) {
		return sports || category == "abertos"
	}
	if !reVersus.MatchString(p.Title) {
		return false
	}
	return sports || reSport.MatchString(p.Title) || reSport.MatchString(p.Category) ||
		(category == "abertos" && reSport.MatchString(p.Description))
}

const maxGames = 200

// handleTVGames lists the games of the next hours (?hours=, at most 30) in the
// channels the user has, once each, with every channel that shows it.
func (s *Server) handleTVGames(w http.ResponseWriter, r *http.Request) {
	games := []*tvGame{}
	if !s.Guide.Enabled() || principal(r).Kids {
		writeJSON(w, http.StatusOK, map[string]any{"games": games, "guide": s.Guide.Enabled(), "pending": 0, "now": time.Now().UTC()})
		return
	}
	channels, pending, ok := s.tvChannels(w, r)
	if !ok {
		return
	}
	now := time.Now()
	until := now.Add(time.Duration(queryInt(r, "hours", 30, 1, 30)) * time.Hour)
	seen := map[string]*tvGame{}
	for _, c := range channels {
		if !s.Guide.Has(c.Name) {
			continue
		}
		for _, p := range s.Guide.Schedule(c.Name, now, until) {
			if !isGame(c.Category, &p) {
				continue
			}
			logo := c.Logo
			if logo == "" {
				logo = c.Poster
			}
			ch := gameChannel{Type: c.Type, ID: c.ID, Name: c.Name, Logo: logo}
			key := epg.Normalize(p.Title) + p.Start.Format(time.RFC3339)
			if g := seen[key]; g != nil {
				if !slices.ContainsFunc(g.Channels, func(o gameChannel) bool { return o.Name == ch.Name }) {
					g.Channels = append(g.Channels, ch)
				}
				continue
			}
			g := &tvGame{Title: p.Title, Start: p.Start, End: p.End, Description: p.Description, Channels: []gameChannel{ch}}
			seen[key] = g
			games = append(games, g)
		}
	}
	sort.SliceStable(games, func(i, j int) bool { return games[i].Start.Before(games[j].Start) })
	if len(games) > maxGames {
		games = games[:maxGames]
	}
	writeJSON(w, http.StatusOK, map[string]any{"games": games, "guide": true, "pending": pending, "now": now.UTC()})
}
