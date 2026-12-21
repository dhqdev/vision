package tmdb

import (
	"context"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"sync"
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
