// Package epg is the TV program guide: what is on each channel now and next,
// hour by hour, as in the Ovion app.
//
// The source is the same as Ovion's: the channel list site publishes
// guia.txt (which channel is which page of meuguia.tv / guiadetv.com) and
// epg.json (the guide already built from those pages, in seconds since the
// epoch). The server reads both every few hours and keeps the next ~30 hours
// in memory, by normalized channel name: add-ons only give names.
package epg

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// Program is one show in a channel's schedule.
type Program struct {
	Title       string    `json:"title"`
	Start       time.Time `json:"start"`
	End         time.Time `json:"end"`
	Category    string    `json:"category,omitempty"`
	Description string    `json:"description,omitempty"`
}

// Status is what the super admin panel shows about the guide.
type Status struct {
	Source    string    `json:"source"`
	Channels  int       `json:"channels"`
	UpdatedAt time.Time `json:"updatedAt"`
	Error     string    `json:"error,omitempty"`
}

const (
	pastWindow   = 3 * time.Hour
	futureWindow = 30 * time.Hour
	refreshEvery = 2 * time.Hour
	retryEvery   = 10 * time.Minute
	maxBody      = 32 << 20
)

// Guide holds the schedule of every known channel.
type Guide struct {
	base   string
	client *http.Client
	log    *slog.Logger
	now    func() time.Time

	mu      sync.RWMutex
	byName  map[string][]Program
	updated time.Time
	lastErr string
}

// New returns a guide reading guia.txt and epg.json from base (a directory
// URL). An empty base disables the guide.
func New(base string, client *http.Client, log *slog.Logger) *Guide {
	if base != "" && !strings.HasSuffix(base, "/") {
		base += "/"
	}
	if client == nil {
		client = &http.Client{Timeout: 60 * time.Second}
	}
	if log == nil {
		log = slog.Default()
	}
	return &Guide{base: base, client: client, log: log, now: time.Now, byName: map[string][]Program{}}
}

// Enabled tells whether a source is configured.
func (g *Guide) Enabled() bool { return g != nil && g.base != "" }

// Run refreshes the guide now and then every few hours until ctx ends.
func (g *Guide) Run(ctx context.Context) {
	if !g.Enabled() {
		return
	}
	wait := 3 * time.Second
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		if err := g.Refresh(ctx); err != nil {
			g.log.Warn("guia de programação não atualizou", "err", err)
			wait = retryEvery
			continue
		}
		wait = refreshEvery
	}
}

// central is epg.json: g = guiadetv slug -> [start, end, title, synopsis],
// m = meuguia code -> [start, end, title, genre], in seconds.
type central struct {
	G map[string][][]any `json:"g"`
	M map[string][][]any `json:"m"`
}

// Refresh downloads the tables and the guide and replaces the schedule.
func (g *Guide) Refresh(ctx context.Context) error {
	err := g.refresh(ctx)
	g.mu.Lock()
	if err != nil {
		g.lastErr = err.Error()
	} else {
		g.lastErr = ""
	}
	g.mu.Unlock()
	return err
}

func (g *Guide) refresh(ctx context.Context) error {
	tables, err := g.fetch(ctx, "guia.txt")
	if err != nil {
		return err
	}
	raw, err := g.fetch(ctx, "epg.json")
	if err != nil {
		return err
	}
	var c central
	if err := json.Unmarshal(raw, &c); err != nil {
		return fmt.Errorf("epg.json inválido: %w", err)
	}
	if len(c.G) == 0 && len(c.M) == 0 {
		return errors.New("epg.json sem programação")
	}
	now := g.now()
	from, to := now.Add(-pastWindow), now.Add(futureWindow)
	out := map[string][]Program{}
	meuguia := map[string]string{}
	sc := bufio.NewScanner(strings.NewReader(string(tables)))
	sc.Buffer(make([]byte, 64<<10), 1<<20)
	for sc.Scan() {
		line := strings.TrimRight(sc.Text(), "\r")
		if strings.TrimSpace(line) == "" || strings.HasPrefix(strings.TrimSpace(line), "#") {
			continue
		}
		f := strings.Split(line, "\t")
		if len(f) < 3 {
			continue
		}
		kind, name, value := strings.TrimSpace(f[0]), Normalize(f[1]), strings.TrimSpace(f[2])
		if name == "" || value == "" {
			continue
		}
		switch kind {
		case "guiadetv": // with synopsis: preferred
			if list := convert(c.G[value], true, from, to); len(list) > 0 {
				out[name] = list
			}
		case "meuguia":
			meuguia[name] = value
		}
	}
	for name, code := range meuguia {
		if _, ok := out[name]; ok {
			continue
		}
		if list := convert(c.M[code], false, from, to); len(list) > 0 {
			out[name] = list
		}
	}
	if len(out) == 0 {
		return errors.New("nenhum canal com programação")
	}
	g.mu.Lock()
	g.byName, g.updated = out, now
	g.mu.Unlock()
	g.log.Info("guia de programação atualizado", "canais", len(out))
	return nil
}

func (g *Guide) fetch(ctx context.Context, name string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.base+name, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Vision/1.0 (guia de programação)")
	res, err := g.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: HTTP %d", name, res.StatusCode)
	}
	return io.ReadAll(io.LimitReader(res.Body, maxBody))
}

// rePlaceholder: linhas que a fonte do guia põe quando não sabe o que passa.
var rePlaceholder = regexp.MustCompile(`(?i)^(no data|no information|to be announced|tba|sem programa[cç][aã]o|programa[cç][aã]o n[aã]o dispon[ií]vel|sem informa[cç][aã]o)\.?$`)

func placeholder(title string) bool { return rePlaceholder.MatchString(title) }

func convert(rows [][]any, synopsis bool, from, to time.Time) []Program {
	out := make([]Program, 0, len(rows))
	for _, r := range rows {
		if len(r) < 3 {
			continue
		}
		start, ok1 := r[0].(float64)
		end, ok2 := r[1].(float64)
		title, ok3 := r[2].(string)
		title = strings.TrimSpace(title)
		if !ok1 || !ok2 || !ok3 || title == "" || end <= start || placeholder(title) {
			continue
		}
		p := Program{Title: title, Start: time.Unix(int64(start), 0).UTC(), End: time.Unix(int64(end), 0).UTC()}
		if !p.End.After(from) || !p.Start.Before(to) {
			continue
		}
		if len(r) > 3 {
			if extra, ok := r[3].(string); ok {
				if synopsis {
					p.Description = cleanSynopsis(extra)
				} else {
					p.Category = strings.TrimSpace(extra)
				}
			}
		}
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Start.Before(out[j].Start) })
	return out
}

// cleanSynopsis keeps the synopsis itself: Ovion's guide appends country,
// year and cast after a 🌍.
func cleanSynopsis(s string) string {
	if i := strings.Index(s, "🌍"); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > 400 {
		s = strings.TrimSpace(string(r[:400])) + "…"
	}
	return s
}

var noise = map[string]bool{"hd": true, "sd": true, "fhd": true, "uhd": true, "4k": true, "br": true, "h265": true, "hevc": true}

// Normalize is the key a channel is found by: no accents, lower case, only
// letters and digits, without "HD"/"FHD"/"BR" at the end and without the
// "BR - " country prefix of the feeds (same rules as Ovion).
func Normalize(s string) string {
	s = reCountry.ReplaceAllString(strings.TrimSpace(s), "")
	var b strings.Builder
	for _, r := range norm.NFD.String(s) {
		switch {
		case unicode.Is(unicode.Mn, r):
		case r == '&':
			b.WriteRune(' ')
		case r < 128 && (unicode.IsLetter(r) || unicode.IsDigit(r)):
			b.WriteRune(unicode.ToLower(r))
		default:
			b.WriteRune(' ')
		}
	}
	tokens := strings.Fields(b.String())
	for len(tokens) > 1 && noise[tokens[len(tokens)-1]] {
		tokens = tokens[:len(tokens)-1]
	}
	return strings.Join(tokens, " ")
}

var reCountry = regexp.MustCompile(`^[A-Z]{2}\s*[-|]\s*`)

// variants are the names tried for a channel, most exact first.
func variants(name string) []string {
	n := Normalize(name)
	if n == "" {
		return nil
	}
	out := []string{n}
	add := func(v string) {
		v = strings.TrimSpace(v)
		if v != "" && v != n {
			out = append(out, v)
		}
	}
	add(strings.TrimPrefix(n, "tv "))
	add(strings.TrimPrefix(n, "canal "))
	add(strings.TrimSuffix(n, " tv"))
	add(strings.TrimSuffix(strings.TrimSuffix(n, " ao vivo"), " 24h"))
	add(strings.ReplaceAll(n, " ", ""))
	return out
}

func (g *Guide) lookup(name string) []Program {
	if g == nil {
		return nil
	}
	g.mu.RLock()
	defer g.mu.RUnlock()
	for _, v := range variants(name) {
		if list, ok := g.byName[v]; ok {
			return list
		}
	}
	return nil
}

// Has tells whether the guide knows the channel.
func (g *Guide) Has(name string) bool { return len(g.lookup(name)) > 0 }

// Now returns the show on air and the next one.
func (g *Guide) Now(name string) (cur, next *Program) {
	list := g.lookup(name)
	now := time.Now()
	if g != nil {
		now = g.now()
	}
	for i := range list {
		p := list[i]
		if !p.End.After(now) {
			continue
		}
		if !p.Start.After(now) {
			cp := p
			cur = &cp
			continue
		}
		np := p
		next = &np
		break
	}
	return cur, next
}

// Schedule returns the shows between from and to.
func (g *Guide) Schedule(name string, from, to time.Time) []Program {
	out := []Program{}
	for _, p := range g.lookup(name) {
		if p.End.After(from) && p.Start.Before(to) {
			out = append(out, p)
		}
	}
	return out
}

// Find returns the current time of a show: the one of the channel with the
// same title closest to start, at most 3 hours away (the guide moves a game
// when the previous one runs late). ok is false when it is not in the guide.
func (g *Guide) Find(channel, title string, start time.Time) (newStart, newEnd time.Time, ok bool) {
	want, best := Normalize(title), 3*time.Hour+1
	for _, p := range g.lookup(channel) {
		if d := p.Start.Sub(start).Abs(); d < best && Normalize(p.Title) == want {
			newStart, newEnd, best, ok = p.Start, p.End, d, true
		}
	}
	return newStart, newEnd, ok
}

// Status reports the source, how many channels and when it was updated.
func (g *Guide) Status() Status {
	if g == nil {
		return Status{}
	}
	g.mu.RLock()
	defer g.mu.RUnlock()
	return Status{Source: g.base, Channels: len(g.byName), UpdatedAt: g.updated, Error: g.lastErr}
}
