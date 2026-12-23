package httpapi

import (
	"context"
	"errors"
	"regexp"
	"sync"
	"time"
	"unicode"

	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/tmdb"
)

// Os add-ons dão o nome em inglês; a ficha, o destaque e o streaming (TMDB), em
// português. Aqui os catálogos, a busca e a Minha lista ganham o mesmo nome da
// ficha: o servidor aprende cada título uma vez, em segundo plano, e guarda. Na
// primeira vez que um título aparece ele ainda sai como veio.

const (
	namesWorkers = 3
	namesPause   = 120 * time.Millisecond // of each worker: TMDB is shared with the pages being opened
	namesQueue   = 4000
	namesMax     = 100_000
	namesKeep    = 180 * 24 * time.Hour
	namesRetry   = 21 * 24 * time.Hour // titles TMDB did not know
)

type nameKey struct{ typ, id string }

type titleNames struct {
	tmdb  *tmdb.Client
	store *store.Store
	learn func(typ, id string, names []string)

	load    sync.Once
	mu      sync.RWMutex
	known   map[nameKey]string // "": none in Portuguese
	asked   map[nameKey]bool   // in the queue
	queue   []nameKey
	workers int
}

func newTitleNames(d Deps) *titleNames {
	n := &titleNames{tmdb: d.TMDB, store: d.Store, known: map[nameKey]string{}, asked: map[nameKey]bool{}}
	if d.Agg != nil {
		n.learn = d.Agg.LearnNames
	}
	return n
}

var imdbID = regexp.MustCompile(`^tt\d+$`)

// ready loads the names saved by earlier runs, once.
func (n *titleNames) ready() bool {
	if !n.tmdb.Enabled() {
		return false
	}
	n.load.Do(func() {
		if n.store == nil {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		now := time.Now()
		list, err := n.store.TitleNames(ctx, now.Add(-namesKeep), now.Add(-namesRetry))
		if err != nil {
			return
		}
		n.mu.Lock()
		defer n.mu.Unlock()
		for _, x := range list[:min(len(list), namesMax)] {
			n.known[nameKey{x.Type, x.ID}] = x.Name
			if x.Name != "" && n.learn != nil {
				n.learn(x.Type, x.ID, []string{x.Name})
			}
		}
	})
	return true
}

// of returns the Portuguese name of a title, or the given one while it is not
// known (it is asked in the background).
func (n *titleNames) of(typ, id, name string) string {
	if (typ != "movie" && typ != "series") || !imdbID.MatchString(id) || !n.ready() {
		return name
	}
	k := nameKey{typ, id}
	n.mu.RLock()
	pt, ok := n.known[k]
	n.mu.RUnlock()
	if ok {
		if pt == "" {
			return name
		}
		return pt
	}
	n.mu.Lock()
	defer n.mu.Unlock()
	if n.asked[k] || len(n.queue) >= namesQueue || len(n.known) >= namesMax {
		return name
	}
	n.asked[k] = true
	n.queue = append(n.queue, k)
	if n.workers < namesWorkers {
		n.workers++
		go n.work()
	}
	return name
}

func (n *titleNames) work() {
	for {
		n.mu.Lock()
		if len(n.queue) == 0 {
			n.workers--
			n.mu.Unlock()
			return
		}
		k := n.queue[0]
		n.queue = n.queue[1:]
		n.mu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		name, err := n.tmdb.Name(ctx, k.typ, k.id)
		cancel()
		if err != nil && !errors.Is(err, tmdb.ErrNotFound) {
			n.mu.Lock()
			delete(n.asked, k) // asked again the next time it shows up
			n.mu.Unlock()
			time.Sleep(time.Second) // TMDB out or refusing: slow down
			continue
		}
		if n.set(k.typ, k.id, name) {
			n.save(k.typ, k.id)
		}
		time.Sleep(namesPause)
	}
}

// set records a name found by the queue or by the details of a title; it tells
// whether there is something new to save.
func (n *titleNames) set(typ, id, name string) bool {
	if (typ != "movie" && typ != "series") || !imdbID.MatchString(id) || !n.ready() {
		return false
	}
	if !latin(name) { // no Portuguese title: TMDB gives the original one
		name = ""
	}
	k := nameKey{typ, id}
	n.mu.Lock()
	old, had := n.known[k]
	delete(n.asked, k)
	n.known[k] = name
	n.mu.Unlock()
	if had && old == name {
		return false
	}
	if name != "" && n.learn != nil {
		n.learn(typ, id, []string{name})
	}
	return true
}

// save writes a known name to the database, for the next run.
func (n *titleNames) save(typ, id string) {
	if n.store == nil {
		return
	}
	n.mu.RLock()
	name := n.known[nameKey{typ, id}]
	n.mu.RUnlock()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = n.store.SaveTitleName(ctx, store.TitleName{Type: typ, ID: id, Name: name})
}

// latin tells a name a Brazilian can read from one in another alphabet.
func latin(name string) bool {
	letters := false
	for _, r := range name {
		if unicode.IsLetter(r) {
			if !unicode.Is(unicode.Latin, r) {
				return false
			}
			letters = true
		} else if unicode.IsDigit(r) {
			letters = true // "1917"
		}
	}
	return letters
}

// The helpers below change the names in place: only for copies.

func (n *titleNames) items(list []stremio.MetaPreview) []stremio.MetaPreview {
	for i := range list {
		list[i].Name = n.of(list[i].Type, list[i].ID, list[i].Name)
	}
	return list
}

func (n *titleNames) rows(rows []aggregator.CatalogRow) []aggregator.CatalogRow {
	for i := range rows {
		n.items(rows[i].Items)
	}
	return rows
}

func (n *titleNames) library(list []store.LibraryItem) []store.LibraryItem {
	for i := range list {
		list[i].Name = n.of(list[i].Type, list[i].ID, list[i].Name)
	}
	return list
}
