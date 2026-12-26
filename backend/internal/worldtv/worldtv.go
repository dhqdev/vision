// Package worldtv is Vision's own list of live channels from all over the
// world, by country.
//
// The list is Famelack's public dataset (github.com/famelack/famelack-data,
// MIT License, Copyright (c) 2026 Famelack LLC): the iptv-org list plus
// channels that broadcast on YouTube, checked almost every day, with what
// stopped working taken out. The logos come from the iptv-org database
// (public domain). The server reads both every few hours and keeps them only
// in memory.
//
// To the rest of Vision it is one more add-on: Transport answers the add-on's
// address inside the process, so the catalogs, the search, the sources and the
// automatic switch between add-ons work the same way. The super admin can turn
// it off like any other.
package worldtv

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// The public sources. The dataset has one JSON file per category (and
// all.json with every channel); the database, CSV tables.
const (
	DefaultBase  = "https://raw.githubusercontent.com/famelack/famelack-data/main/tv/"
	DefaultLogos = "https://raw.githubusercontent.com/iptv-org/database/master/data/"
)

const (
	refreshEvery = 6 * time.Hour
	retryEvery   = 5 * time.Minute
	maxBody      = 32 << 20
	// homeCountry: its channels marked as blocked outside the country stay.
	homeCountry = "br"
	// tooFew: a list with fewer channels than this is a broken file, not news.
	tooFew = 50
)

// Channel is a live channel.
type Channel struct {
	ID        string // the dataset's id
	Name      string
	Country   string // ISO 3166, lower case
	Languages []string
	Genres    []string // in Portuguese
	Logo      string
	Streams   []string // HLS addresses
	YouTube   []string // ids of live videos
	search    string
}

// OnlyYouTube tells whether the channel has no other source.
func (c *Channel) OnlyYouTube() bool { return len(c.Streams) == 0 }

// Country is a country with channels.
type Country struct {
	Code  string `json:"code"`
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// Status is what the list has now.
type Status struct {
	Channels  int       `json:"channels"`
	Countries int       `json:"countries"`
	UpdatedAt time.Time `json:"updatedAt"`
	Error     string    `json:"error,omitempty"`
}

// List holds every channel.
type List struct {
	base, logos string
	client      *http.Client
	log         *slog.Logger

	ready     chan struct{} // closed when the first list arrives
	mu        sync.RWMutex
	channels  []*Channel // Brazilian first, then by name
	byID      map[string]*Channel
	byCountry map[string][]*Channel
	etag      string
	updated   time.Time
	lastErr   string
}

// New returns a list reading the dataset from base and the logos from logos
// (directory URLs). An empty base turns it off.
func New(base, logos string, client *http.Client, log *slog.Logger) *List {
	slash := func(s string) string {
		if s != "" && !strings.HasSuffix(s, "/") {
			s += "/"
		}
		return s
	}
	if log == nil {
		log = slog.Default()
	}
	return &List{base: slash(base), logos: slash(logos), client: client, log: log, ready: make(chan struct{})}
}

// Enabled tells whether there is a source.
func (l *List) Enabled() bool { return l != nil && l.base != "" }

// Run reads the list now and then every few hours until ctx ends.
func (l *List) Run(ctx context.Context) {
	if !l.Enabled() {
		return
	}
	for {
		wait := refreshEvery
		if err := l.Refresh(ctx); err != nil {
			l.log.Warn("world channels not updated (will retry)", "err", err)
			wait = retryEvery
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
	}
}

// entry is a channel as the dataset writes it.
type entry struct {
	NanoID  string `json:"nanoid"`
	Name    string `json:"name"`
	Sources struct {
		Streams []string `json:"streams"`
		YouTube []string `json:"youtube"`
	} `json:"sources"`
	Languages  []string `json:"languages"`
	Country    string   `json:"country"`
	GeoBlocked bool     `json:"isGeoBlocked"`
}

// categories are the dataset's files, by the name a viewer reads. "general"
// says nothing and comes last.
var categories = []struct{ file, name string }{
	{"news", "Notícias"}, {"top-news", "Notícias"}, {"sports", "Esportes"}, {"movies", "Filmes"}, {"series", "Séries"},
	{"kids", "Infantil"}, {"animation", "Animação"}, {"documentary", "Documentários"}, {"music", "Música"},
	{"religious", "Religiosos"}, {"comedy", "Comédia"}, {"classic", "Clássicos"}, {"cooking", "Culinária"},
	{"culture", "Cultura"}, {"education", "Educação"}, {"science", "Ciência"}, {"lifestyle", "Estilo de vida"},
	{"travel", "Viagem"}, {"outdoor", "Ar livre"}, {"auto", "Carros"}, {"business", "Negócios"},
	{"legislative", "Política"}, {"shop", "Compras"}, {"family", "Família"}, {"weather", "Previsão do tempo"},
	{"relax", "Para relaxar"}, {"show", "Shows"}, {"interactive", "Interativo"}, {"public", "TV pública"},
	{"entertainment", "Entretenimento"}, {"general", "Geral"},
}

// Refresh downloads the list again when it changed. The current one stays
// when anything goes wrong.
func (l *List) Refresh(ctx context.Context) error {
	err := l.refresh(ctx)
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lastErr = ""
	if err != nil {
		l.lastErr = err.Error()
	}
	return err
}

func (l *List) refresh(ctx context.Context) error {
	l.mu.RLock()
	old := l.etag
	l.mu.RUnlock()
	var all []entry
	etag, err := l.readJSON(ctx, "categories/all.json", old, &all)
	if errors.Is(err, errSame) {
		l.mu.Lock()
		l.updated = time.Now()
		l.mu.Unlock()
		return nil
	}
	if err != nil {
		return err
	}
	channels := make([]*Channel, 0, len(all))
	byID := make(map[string]*Channel, len(all))
	for _, e := range all {
		if c := toChannel(e); c != nil && byID[c.ID] == nil {
			byID[c.ID] = c
			channels = append(channels, c)
		}
	}
	if len(channels) < tooFew {
		return fmt.Errorf("only %d channels in the list", len(channels))
	}
	// The categories and the logos are a bonus: without them, the channels
	// still go on air (and the next refresh reads everything again).
	complete := true
	for _, cat := range categories {
		var in []struct {
			NanoID string `json:"nanoid"`
		}
		if _, err := l.readJSON(ctx, "categories/"+cat.file+".json", "", &in); err != nil {
			if !errors.Is(err, errMissing) {
				complete = false
				l.log.Warn("world channels: category not read", "category", cat.file, "err", err)
			}
			continue
		}
		for _, x := range in {
			if c := byID[x.NanoID]; c != nil && !slices.Contains(c.Genres, cat.name) && (cat.file != "general" || len(c.Genres) == 0) {
				c.Genres = append(c.Genres, cat.name)
			}
		}
	}
	if l.logos != "" {
		if err := l.readLogos(ctx, channels); err != nil {
			complete = false
			l.log.Warn("world channels: logos not read", "err", err)
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	slices.SortStableFunc(channels, func(a, b *Channel) int {
		if ha, hb := a.Country == homeCountry, b.Country == homeCountry; ha != hb {
			if ha {
				return -1
			}
			return 1
		}
		return strings.Compare(a.search, b.search)
	})
	byCountry := map[string][]*Channel{}
	for _, c := range channels {
		byCountry[c.Country] = append(byCountry[c.Country], c)
	}
	if !complete {
		etag = ""
	}
	l.mu.Lock()
	first := l.channels == nil
	l.channels, l.byID, l.byCountry, l.etag, l.updated = channels, byID, byCountry, etag, time.Now()
	l.mu.Unlock()
	if first {
		close(l.ready)
	}
	l.log.Info("world channels updated", "channels", len(channels), "countries", len(byCountry))
	return nil
}

var (
	reID       = regexp.MustCompile(`^[A-Za-z0-9_-]{6,40}$`)
	reCountry  = regexp.MustCompile(`^[a-z]{2}$`)
	reYouTube  = regexp.MustCompile(`^https://www\.youtube(?:-nocookie)?\.com/embed/([A-Za-z0-9_-]{11})(?:\?.*)?$`)
	reNameTail = regexp.MustCompile(`(?i)[\s:|–-]+ao vivo$`)
	// "Cartoon Network Latin America Brazil" is Cartoon Network to a viewer
	// here, the name the guide and the other add-ons know it by.
	reFeedBR = regexp.MustCompile(`(?i)\s+latin america brazil$`)
)

// toChannel checks a channel of the dataset; nil when it is of no use here:
// no source, or only seen from inside another country.
func toChannel(e entry) *Channel {
	c := &Channel{ID: e.NanoID, Name: strings.Join(strings.Fields(e.Name), " "), Country: strings.ToLower(e.Country), Languages: e.Languages}
	if c.Country == "uk" { // the dataset's code for the United Kingdom
		c.Country = "gb"
	}
	if !reID.MatchString(c.ID) || !reCountry.MatchString(c.Country) || (e.GeoBlocked && c.Country != homeCountry) {
		return nil
	}
	c.Name = reNameTail.ReplaceAllString(c.Name, "")
	if c.Country == homeCountry {
		c.Name = accents(reFeedBR.ReplaceAllString(c.Name, ""))
	}
	if c.Name == "" || len(c.Name) > 120 {
		return nil
	}
	for _, s := range e.Sources.Streams {
		if webURL(s) && !slices.Contains(c.Streams, s) {
			c.Streams = append(c.Streams, s)
		}
	}
	for _, y := range e.Sources.YouTube {
		if m := reYouTube.FindStringSubmatch(y); m != nil && !slices.Contains(c.YouTube, m[1]) {
			c.YouTube = append(c.YouTube, m[1])
		}
	}
	if len(c.Streams) == 0 && len(c.YouTube) == 0 {
		return nil
	}
	c.search = fold(c.Name)
	return c
}

// The dataset writes most Brazilian names without accents.
var accented = map[string]string{
	"Alianca": "Aliança", "Camara": "Câmara", "Cancao": "Canção", "Cicero": "Cícero", "Comunitaria": "Comunitária", "Conexao": "Conexão",
	"Critica": "Crítica", "Cuiaba": "Cuiabá", "Curuca": "Curuçá", "Difusao": "Difusão", "Educacao": "Educação", "Guara": "Guará",
	"Jundiai": "Jundiaí", "Maceio": "Maceió", "Marica": "Maricá", "Metropole": "Metrópole", "Noticias": "Notícias", "Petropolis": "Petrópolis", "Sao": "São",
}

func accents(name string) string {
	words := strings.Split(name, " ")
	for i, w := range words {
		if a := accented[w]; a != "" {
			words[i] = a
		}
	}
	return strings.Join(words, " ")
}

func webURL(s string) bool {
	u, err := url.Parse(s)
	return err == nil && len(s) <= 2000 && u.Host != "" && (u.Scheme == "https" || u.Scheme == "http")
}

// fold is a name as it is compared: no accents, lower case, only letters and
// digits, one space between words.
func fold(s string) string {
	var b strings.Builder
	space := false
	for _, r := range norm.NFD.String(strings.ToLower(s)) {
		switch {
		case unicode.IsLetter(r) || unicode.IsDigit(r) || r == '+' || r == '&':
			if space && b.Len() > 0 {
				b.WriteByte(' ')
			}
			space = false
			b.WriteRune(r)
		case !unicode.Is(unicode.Mn, r):
			space = true
		}
	}
	return b.String()
}

// readLogos finds the channels in the iptv-org database, by country and name
// (or another name of the channel), and takes the logo from there.
func (l *List) readLogos(ctx context.Context, channels []*Channel) error {
	wanted := make(map[string][]*Channel, len(channels))
	for _, c := range channels {
		k := c.Country + "/" + strings.ReplaceAll(c.search, " ", "")
		wanted[k] = append(wanted[k], c)
	}
	found := map[string][]*Channel{} // database id -> channels
	err := l.readCSV(ctx, "channels.csv", func(row map[string]string) {
		country := strings.ToLower(row["country"])
		if country == "uk" {
			country = "gb"
		}
		for _, name := range append([]string{row["name"]}, strings.Split(row["alt_names"], ";")...) {
			k := country + "/" + strings.ReplaceAll(fold(name), " ", "")
			if list := wanted[k]; list != nil {
				found[row["id"]] = append(found[row["id"]], list...)
				delete(wanted, k)
			}
		}
	})
	if err != nil {
		return err
	}
	// The channel's own logo first: "feed" is a regional version of it, and
	// old TVs draw SVG slowly.
	good := map[*Channel]bool{}
	return l.readCSV(ctx, "logos.csv", func(row map[string]string) {
		if !strings.HasPrefix(row["url"], "https://") || !webURL(row["url"]) || row["in_use"] == "FALSE" {
			return
		}
		own := row["feed"] == "" && row["format"] != "SVG"
		for _, c := range found[row["channel"]] {
			if c.Logo == "" || (own && !good[c]) {
				c.Logo, good[c] = row["url"], own
			}
		}
	})
}

var (
	errSame    = errors.New("not modified")
	errMissing = errors.New("not found")
)

func (l *List) open(ctx context.Context, u, etag string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Vision/1.0 (canais do mundo)")
	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	res, err := l.client.Do(req)
	if err != nil {
		return nil, err
	}
	switch res.StatusCode {
	case http.StatusOK:
		return res, nil
	case http.StatusNotModified:
		err = errSame
	case http.StatusNotFound:
		err = errMissing
	default:
		err = fmt.Errorf("HTTP %d", res.StatusCode)
	}
	res.Body.Close()
	return nil, err
}

func (l *List) readJSON(ctx context.Context, name, etag string, out any) (string, error) {
	res, err := l.open(ctx, l.base+name, etag)
	if err != nil {
		return "", fmt.Errorf("%s: %w", name, err)
	}
	defer res.Body.Close()
	if err := json.NewDecoder(io.LimitReader(res.Body, maxBody)).Decode(out); err != nil {
		return "", fmt.Errorf("%s: %w", name, err)
	}
	return res.Header.Get("ETag"), nil
}

// readCSV reads a table row by row (the tables have tens of thousands of rows,
// and only a few matter).
func (l *List) readCSV(ctx context.Context, name string, each func(map[string]string)) error {
	res, err := l.open(ctx, l.logos+name, "")
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	defer res.Body.Close()
	r := csv.NewReader(io.LimitReader(res.Body, maxBody))
	r.FieldsPerRecord, r.LazyQuotes, r.ReuseRecord = -1, true, true
	head, err := r.Read()
	if err != nil {
		return fmt.Errorf("%s: %w", name, err)
	}
	head = slices.Clone(head)
	row := make(map[string]string, len(head))
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		clear(row)
		for i, v := range rec {
			if i < len(head) {
				row[head[i]] = strings.Clone(v)
			}
		}
		each(row)
	}
}

// CountryName is the country in Portuguese.
func CountryName(code string) string {
	if n := countryNames[code]; n != "" {
		return n
	}
	return strings.ToUpper(code)
}

// Countries lists the countries with channels: Brazil, Portugal, then by name.
func (l *List) Countries(youtube bool) []Country {
	out := []Country{}
	if !l.Enabled() {
		return out
	}
	l.mu.RLock()
	defer l.mu.RUnlock()
	for code, list := range l.byCountry {
		n := len(list)
		if !youtube {
			for _, c := range list {
				if c.OnlyYouTube() {
					n--
				}
			}
		}
		if n > 0 {
			out = append(out, Country{Code: code, Name: CountryName(code), Count: n})
		}
	}
	rank := map[string]int{homeCountry: -2, "pt": -1}
	slices.SortFunc(out, func(a, b Country) int {
		if ra, rb := rank[a.Code], rank[b.Code]; ra != rb {
			return ra - rb
		}
		return strings.Compare(fold(a.Name), fold(b.Name))
	})
	return out
}

// Of lists the channels of a country, by name.
func (l *List) Of(country string, youtube bool) []*Channel {
	if !l.Enabled() {
		return nil
	}
	l.mu.RLock()
	defer l.mu.RUnlock()
	out := make([]*Channel, 0, len(l.byCountry[country]))
	for _, c := range l.byCountry[country] {
		if youtube || !c.OnlyYouTube() {
			out = append(out, c)
		}
	}
	return out
}

// Get returns a channel by id, or nil.
func (l *List) Get(id string) *Channel {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return l.byID[id]
}

// Search finds channels whose name has every word of the query: the exact
// name first, then the ones that start with it. The name of a country brings
// its channels.
func (l *List) Search(query string, limit int) []*Channel {
	q := fold(query)
	if q == "" {
		return nil
	}
	words := strings.Fields(q)
	l.mu.RLock()
	defer l.mu.RUnlock()
	var tiers [4][]*Channel
	for _, c := range l.channels {
		switch {
		case c.search == q:
			tiers[0] = append(tiers[0], c)
		case strings.HasPrefix(c.search, q+" "):
			tiers[1] = append(tiers[1], c)
		case hasWords(c.search, words):
			tiers[2] = append(tiers[2], c)
		}
	}
	for code := range maps.Keys(l.byCountry) {
		if fold(CountryName(code)) == q {
			tiers[3] = l.byCountry[code]
		}
	}
	out := []*Channel{}
	seen := map[string]bool{}
	for _, t := range tiers {
		for _, c := range t {
			if !seen[c.ID] && len(out) < limit {
				seen[c.ID] = true
				out = append(out, c)
			}
		}
	}
	return out
}

func hasWords(name string, words []string) bool {
	for _, w := range words {
		if !strings.Contains(name, w) {
			return false
		}
	}
	return true
}

// Status tells how many channels there are and when they were read.
func (l *List) Status() Status {
	if !l.Enabled() {
		return Status{}
	}
	l.mu.RLock()
	defer l.mu.RUnlock()
	return Status{Channels: len(l.channels), Countries: len(l.byCountry), UpdatedAt: l.updated, Error: l.lastErr}
}
