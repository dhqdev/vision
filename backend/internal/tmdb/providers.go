package tmdb

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Region is the country whose streaming catalogs are browsed.
const Region = "BR"

// featured are the streaming services shown on Home, in this order (TMDB
// provider ids): Netflix, Prime Video, Disney+, Max, Apple TV+, Globoplay,
// Paramount+, Crunchyroll.
var featured = []int{8, 119, 337, 1899, 350, 307, 531, 283}

// StreamingService is a streaming service with its logo.
type StreamingService struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
	Logo string `json:"logo,omitempty"`
}

// ProviderTitle is a title of a streaming service, with the IMDb id the
// add-ons know it by.
type ProviderTitle struct {
	ID          string  `json:"id"` // IMDb id
	Type        string  `json:"type"`
	Name        string  `json:"name"`
	Poster      string  `json:"poster,omitempty"`
	Background  string  `json:"background,omitempty"`
	ReleaseInfo string  `json:"releaseInfo,omitempty"`
	Rating      float64 `json:"imdbRating,omitempty"`
	Description string  `json:"description,omitempty"`
}

// ProviderPage is one page of a streaming service's titles.
type ProviderPage struct {
	Items   []ProviderTitle `json:"items"`
	HasMore bool            `json:"hasMore"`
}

// StreamingServices lists the featured services available in the region.
func (c *Client) StreamingServices(ctx context.Context) ([]StreamingService, error) {
	v, err := c.cached(ctx, "providers:"+Region, 24*time.Hour, func(ctx context.Context) (any, error) {
		found := map[int]StreamingService{}
		for _, kind := range []string{"movie", "tv"} {
			var raw struct {
				Results []struct {
					ID   int    `json:"provider_id"`
					Name string `json:"provider_name"`
					Logo string `json:"logo_path"`
				} `json:"results"`
			}
			q := url.Values{"watch_region": {Region}, "language": {"pt-BR"}}
			if err := c.get(ctx, "watch/providers/"+kind, q, &raw); err != nil {
				return nil, err
			}
			for _, p := range raw.Results {
				if slices.Contains(featured, p.ID) {
					found[p.ID] = StreamingService{ID: p.ID, Name: p.Name, Logo: image("w300", p.Logo)}
				}
			}
		}
		out := []StreamingService{}
		for _, id := range featured {
			if s, ok := found[id]; ok {
				out = append(out, s)
			}
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]StreamingService), nil
}

// ProviderTitles lists the most popular titles of a streaming service in the
// region (movies or series), 20 per page.
func (c *Client) ProviderTitles(ctx context.Context, provider int, typ string, page int) (*ProviderPage, error) {
	kind := "movie"
	if typ == "series" {
		kind = "tv"
	}
	if page < 1 {
		page = 1
	}
	key := fmt.Sprintf("provider:%s:%d:%s:%d", Region, provider, kind, page)
	v, err := c.cached(ctx, key, 6*time.Hour, func(ctx context.Context) (any, error) {
		var raw struct {
			Page       int `json:"page"`
			TotalPages int `json:"total_pages"`
			Results    []struct {
				ID          int     `json:"id"`
				Title       string  `json:"title"`
				Name        string  `json:"name"`
				Poster      string  `json:"poster_path"`
				Backdrop    string  `json:"backdrop_path"`
				ReleaseDate string  `json:"release_date"`
				FirstAir    string  `json:"first_air_date"`
				Vote        float64 `json:"vote_average"`
				Overview    string  `json:"overview"`
			} `json:"results"`
		}
		q := url.Values{
			"watch_region": {Region}, "with_watch_providers": {strconv.Itoa(provider)},
			"with_watch_monetization_types": {"flatrate|free|ads"},
			"sort_by":                       {"popularity.desc"}, "language": {"pt-BR"}, "include_adult": {"false"},
			"page": {strconv.Itoa(page)}, "vote_count.gte": {"20"},
		}
		if err := c.get(ctx, "discover/"+kind, q, &raw); err != nil {
			return nil, err
		}
		// The add-ons know titles by their IMDb id: look them up in parallel.
		items := make([]ProviderTitle, len(raw.Results))
		var wg sync.WaitGroup
		sem := make(chan struct{}, 8)
		for i, x := range raw.Results {
			if x.Poster == "" {
				continue
			}
			wg.Add(1)
			go func() {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				imdb, err := c.imdbOf(ctx, kind, x.ID)
				if err != nil || imdb == "" {
					return
				}
				it := ProviderTitle{
					ID: imdb, Type: typ, Name: firstNonEmpty(x.Title, x.Name),
					Poster: image("w342", x.Poster), Background: image("w1280", x.Backdrop),
					Rating: round1(x.Vote), Description: x.Overview,
				}
				if typ != "series" {
					it.Type = "movie"
				}
				if d := firstNonEmpty(x.ReleaseDate, x.FirstAir); len(d) >= 4 {
					it.ReleaseInfo = d[:4]
				}
				items[i] = it
			}()
		}
		wg.Wait()
		out := &ProviderPage{Items: []ProviderTitle{}, HasMore: raw.Page < raw.TotalPages && raw.Page < 50}
		for _, it := range items {
			if it.ID != "" {
				out.Items = append(out.Items, it)
			}
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return v.(*ProviderPage), nil
}

// imdbOf is the IMDb id of a TMDB movie or TV show (kept for a week).
func (c *Client) imdbOf(ctx context.Context, kind string, id int) (string, error) {
	v, err := c.cached(ctx, fmt.Sprintf("imdb:%s:%d", kind, id), 7*24*time.Hour, func(ctx context.Context) (any, error) {
		var raw struct {
			IMDbID string `json:"imdb_id"`
		}
		if err := c.get(ctx, fmt.Sprintf("%s/%d/external_ids", kind, id), nil, &raw); err != nil {
			return nil, err
		}
		if !imdbRe.MatchString(raw.IMDbID) {
			return "", nil
		}
		return raw.IMDbID, nil
	})
	if err != nil {
		return "", err
	}
	return v.(string), nil
}

// SearchItem is a title found by TMDB: a movie or a series, with its genres.
type SearchItem struct {
	ProviderTitle
	Genres []string
	TMDBID int
	// Names: in Portuguese, in English and as it was released.
	Names []string
}

type foundJSON struct {
	ID        int    `json:"id"`
	MediaType string `json:"media_type"`
	Title     string `json:"title"`
	Name      string `json:"name"`
	// As it was released, in its own language.
	OriginalTitle string `json:"original_title"`
	OriginalName  string `json:"original_name"`
	english       string
	Poster        string  `json:"poster_path"`
	Backdrop      string  `json:"backdrop_path"`
	ReleaseDate   string  `json:"release_date"`
	FirstAir      string  `json:"first_air_date"`
	Vote          float64 `json:"vote_average"`
	Overview      string  `json:"overview"`
	GenreIDs      []int   `json:"genre_ids"`
	Adult         bool    `json:"adult"`
	Popularity    float64 `json:"popularity"`
	// People: their picture and what they are best known for.
	Photo    string      `json:"profile_path"`
	KnownFor []foundJSON `json:"known_for"`
}

// nameSearch is what a search by name found.
type nameSearch struct {
	byName, byPerson []SearchItem
	people           []FoundPerson
	personFirst      bool // the best answer is a person, not a title
}

// searchMax: titles looked up per search (each one costs a request for its IMDb id).
const searchMax = 10

// Search finds movies and series by their name in any language, Portuguese
// included, or by the name of someone in them. byPerson are the titles of the
// people found.
func (c *Client) Search(ctx context.Context, query string) (byName, byPerson []SearchItem, err error) {
	f, err := c.search(ctx, query)
	return f.byName, f.byPerson, err
}

func (c *Client) search(ctx context.Context, query string) (nameSearch, error) {
	v, err := c.cached(ctx, "search:"+strings.ToLower(query), 12*time.Hour, func(ctx context.Context) (any, error) {
		var raw struct {
			Results []foundJSON `json:"results"`
		}
		// The same search twice: the names in Portuguese and the names in English.
		var inEnglish struct {
			Results []foundJSON `json:"results"`
		}
		ask := func(lang string, out any) error {
			return c.get(ctx, "search/multi", url.Values{"query": {query}, "language": {lang}, "region": {Region}, "include_adult": {"false"}}, out)
		}
		var wg sync.WaitGroup
		wg.Add(1)
		go func() { defer wg.Done(); _ = ask("en-US", &inEnglish) }() // without it, the original name still helps
		err := ask("pt-BR", &raw)
		wg.Wait()
		if err != nil {
			return nil, err
		}
		type ref struct {
			kind string
			id   int
		}
		english := map[ref]string{}
		for _, x := range inEnglish.Results {
			english[ref{x.MediaType, x.ID}] = firstNonEmpty(x.Title, x.Name)
		}
		for i, x := range raw.Results {
			raw.Results[i].english = english[ref{x.MediaType, x.ID}]
		}
		var titles, known []foundJSON
		f := nameSearch{personFirst: len(raw.Results) > 0 && raw.Results[0].MediaType == "person"}
		for _, x := range raw.Results {
			if x.MediaType == "person" {
				if x.Popularity < 0.5 || x.Adult {
					continue
				}
				if len(f.people) == 0 && x.Popularity >= 1 { // the first one is who was meant
					known = x.KnownFor
				}
				f.people = append(f.people, FoundPerson{ID: x.ID, Name: x.Name, Photo: image("w185", x.Photo)})
				continue
			}
			titles = append(titles, x)
		}
		f.byName, _ = c.searchItems(ctx, titles, searchMax)
		f.byPerson, _ = c.searchItems(ctx, known, searchMax)
		return f, nil
	})
	if err != nil {
		return nameSearch{}, err
	}
	return v.(nameSearch), nil
}

// searchItems turns what TMDB found into titles the add-ons know (IMDb id).
// missed: how many were left out because TMDB did not say which one they are.
func (c *Client) searchItems(ctx context.Context, list []foundJSON, limit int) (found []SearchItem, missed int) {
	list = slices.DeleteFunc(slices.Clone(list), func(x foundJSON) bool {
		return x.Adult || x.Poster == "" || (x.MediaType != "movie" && x.MediaType != "tv")
	})
	if len(list) > limit {
		list = list[:limit]
	}
	items := make([]SearchItem, len(list))
	var failed atomic.Int32
	var wg sync.WaitGroup
	sem := make(chan struct{}, 10)
	for i, x := range list {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			imdb, err := c.imdbOf(ctx, x.MediaType, x.ID)
			if err != nil && !errors.Is(err, ErrNotFound) {
				failed.Add(1)
			}
			if err != nil || imdb == "" {
				return
			}
			it := SearchItem{ProviderTitle: ProviderTitle{
				ID: imdb, Type: "movie", Name: firstNonEmpty(x.Title, x.Name),
				Poster: image("w342", x.Poster), Background: image("w1280", x.Backdrop),
				Rating: round1(x.Vote), Description: x.Overview,
			}}
			it.TMDBID = x.ID
			for _, n := range []string{it.Name, x.english, x.OriginalTitle, x.OriginalName} {
				if n != "" && !slices.Contains(it.Names, n) {
					it.Names = append(it.Names, n)
				}
			}
			if x.MediaType == "tv" {
				it.Type = "series"
			}
			if d := firstNonEmpty(x.ReleaseDate, x.FirstAir); len(d) >= 4 {
				it.ReleaseInfo = d[:4]
			}
			for _, g := range x.GenreIDs {
				if n, ok := genreNames[g]; ok {
					it.Genres = append(it.Genres, n)
				}
			}
			items[i] = it
		}()
	}
	wg.Wait()
	return slices.DeleteFunc(items, func(it SearchItem) bool { return it.ID == "" }), int(failed.Load())
}
