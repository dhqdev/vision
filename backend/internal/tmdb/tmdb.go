// Package tmdb enriches titles with The Movie Database: Portuguese synopsis
// and title, posters, wide backgrounds, logos, cast with photos, director,
// trailer, Brazilian age rating and where to watch in Brazil.
//
// It is the server-side TMDB access of the Ovion app brought to Vision: the
// keys never reach the browser, several keys can be given (when one is refused
// or rate-limited the next one answers, and the one that worked is tried
// first next time) and every answer is kept in memory.
package tmdb

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/cache"
)

// Base is the TMDB API root (tests point it to a fake server).
var Base = "https://api.themoviedb.org/3/"

const img = "https://image.tmdb.org/t/p/"

// ErrDisabled is returned when no key is configured.
var ErrDisabled = errors.New("tmdb disabled")

// ErrNotFound is returned when TMDB does not know the title.
var ErrNotFound = errors.New("title not found on TMDB")

// Client talks to TMDB.
type Client struct {
	http  *http.Client
	keys  []string
	pref  atomic.Int32
	cache *cache.Cache[any]
	group singleflight.Group
}

// New creates a client; with no keys every call returns ErrDisabled.
func New(httpClient *http.Client, keys []string) *Client {
	return &Client{http: httpClient, keys: keys, cache: cache.New[any](4000)}
}

// Enabled reports whether a key is configured.
func (c *Client) Enabled() bool { return c != nil && len(c.keys) > 0 }

// Person is someone in the cast.
type Person struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Role  string `json:"role,omitempty"`
	Photo string `json:"photo,omitempty"`
}

// Video is a trailer on YouTube.
type Video struct {
	ID       string
	Name     string
	Language string // ISO 639-1
}

// Provider is an official service that has the title in Brazil.
type Provider struct {
	Name string `json:"name"`
	Logo string `json:"logo,omitempty"`
	Kind string `json:"kind"` // flatrate (subscription), rent, buy, free, ads
}

// Details is the enriched information of a movie or series.
type Details struct {
	TMDBID        int        `json:"tmdbId"`
	IMDbID        string     `json:"imdbId,omitempty"`
	Type          string     `json:"type"` // movie | series
	Title         string     `json:"title"`
	OriginalTitle string     `json:"originalTitle,omitempty"`
	Overview      string     `json:"overview,omitempty"`
	Tagline       string     `json:"tagline,omitempty"`
	Runtime       int        `json:"runtime,omitempty"` // minutes (of an episode for series)
	Certification string     `json:"certification,omitempty"`
	Rating        float64    `json:"rating,omitempty"`
	Votes         int        `json:"votes,omitempty"`
	Year          string     `json:"year,omitempty"`
	Released      string     `json:"released,omitempty"`
	Genres        []string   `json:"genres"`
	Signature     []string   `json:"signature"` // directors, or creators of a series
	Writers       []string   `json:"writers"`
	Studio        string     `json:"studio,omitempty"`
	Cast          []Person   `json:"cast"`
	Poster        string     `json:"poster,omitempty"`
	PosterClean   string     `json:"posterClean,omitempty"` // poster without text (for a logo on top)
	Backdrop      string     `json:"backdrop,omitempty"`
	Scenes        []string   `json:"scenes,omitempty"` // other pictures of it, without text
	Logo          string     `json:"logo,omitempty"`
	Trailer       string     `json:"trailer,omitempty"` // YouTube id
	Trailers      []Video    `json:"-"`                 // every one, the best first (GET /api/trailers)
	Seasons       int        `json:"seasons,omitempty"`
	Providers     []Provider `json:"providers"`
	ProvidersLink string     `json:"providersLink,omitempty"`
	// Ficha completa (a página do título no computador).
	OriginalLanguage string      `json:"originalLanguage,omitempty"` // ISO 639-1
	SpokenLanguages  []string    `json:"spokenLanguages"`            // ISO 639-1
	Budget           int64       `json:"budget,omitempty"`           // US$
	Revenue          int64       `json:"revenue,omitempty"`          // US$
	Status           string      `json:"status,omitempty"`           // Released, Ended, Returning Series…
	Collection       *Collection `json:"collection,omitempty"`
	Companies        []Company   `json:"companies"` // estúdios (ou canais, numa série), com logo quando há
	Episodes         int         `json:"episodes,omitempty"`
	LastAirDate      string      `json:"lastAirDate,omitempty"`
}

// Episode is the Portuguese information of one episode.
// Collection is the saga a movie belongs to.
type Collection struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	Poster   string `json:"poster,omitempty"`
	Backdrop string `json:"backdrop,omitempty"`
}

// Company is a studio or TV network.
type Company struct {
	Name    string `json:"name"`
	Logo    string `json:"logo,omitempty"`
	Country string `json:"country,omitempty"`
}

type Episode struct {
	Season   int     `json:"season"`
	Episode  int     `json:"episode"`
	Name     string  `json:"name,omitempty"`
	Overview string  `json:"overview,omitempty"`
	Still    string  `json:"still,omitempty"`
	Released string  `json:"released,omitempty"`
	Runtime  int     `json:"runtime,omitempty"`
	Rating   float64 `json:"rating,omitempty"`
}

var imdbRe = regexp.MustCompile(`^tt\d{1,12}$`)

// Ref is a title as TMDB knows it.
type Ref struct {
	ID     int
	Series bool
}

// Resolve turns a Stremio id ("tt0133093", "tt0903747:1:2", "tmdb:603")
// into a TMDB id. typ is the Stremio type (movie or series).
func (c *Client) Resolve(ctx context.Context, typ, id string) (Ref, error) {
	if !c.Enabled() {
		return Ref{}, ErrDisabled
	}
	series := typ == "series" || typ == "tv"
	if typ != "movie" && !series {
		return Ref{}, ErrNotFound
	}
	base, _, _ := strings.Cut(id, ":")
	if strings.HasPrefix(id, "tmdb:") {
		n, err := strconv.Atoi(strings.SplitN(strings.TrimPrefix(id, "tmdb:"), ":", 2)[0])
		if err != nil || n <= 0 {
			return Ref{}, ErrNotFound
		}
		return Ref{ID: n, Series: series}, nil
	}
	if !imdbRe.MatchString(base) {
		return Ref{}, ErrNotFound
	}
	found, err := c.find(ctx, base)
	if err != nil {
		return Ref{}, err
	}
	ref, _, err := found.pick(series)
	return ref, err
}

// found is what TMDB has under an IMDb id: a movie, a series or both.
type found struct {
	movie, tv         int
	movieName, tvName string // in Portuguese
}

func (f found) pick(series bool) (Ref, string, error) {
	switch {
	case f.tv > 0 && (series || f.movie == 0): // the add-on and TMDB may disagree on the kind: trust TMDB
		return Ref{ID: f.tv, Series: true}, f.tvName, nil
	case f.movie > 0:
		return Ref{ID: f.movie}, f.movieName, nil
	}
	return Ref{}, "", ErrNotFound
}

// find asks what is under an IMDb id, keeping the answer in memory.
func (c *Client) find(ctx context.Context, imdb string) (found, error) {
	v, err := c.cached(ctx, "find:"+imdb, 7*24*time.Hour, func(ctx context.Context) (any, error) { return c.ask(ctx, imdb) })
	if err != nil {
		return found{}, err
	}
	return v.(found), nil
}

func (c *Client) ask(ctx context.Context, imdb string) (found, error) {
	var r struct {
		Movie []struct {
			ID    int    `json:"id"`
			Title string `json:"title"`
		} `json:"movie_results"`
		TV []struct {
			ID   int    `json:"id"`
			Name string `json:"name"`
		} `json:"tv_results"`
	}
	if err := c.get(ctx, "find/"+imdb, url.Values{"external_source": {"imdb_id"}, "language": {"pt-BR"}}, &r); err != nil {
		return found{}, err
	}
	var f found
	if len(r.Movie) > 0 {
		f.movie, f.movieName = r.Movie[0].ID, r.Movie[0].Title
	}
	if len(r.TV) > 0 {
		f.tv, f.tvName = r.TV[0].ID, r.TV[0].Name
	}
	return f, nil
}

// Name returns the Portuguese name of a movie or series by its IMDb id. The
// answer is not kept here (the caller does it): thousands of names would push
// out of memory what the pages use.
func (c *Client) Name(ctx context.Context, typ, imdb string) (string, error) {
	if !c.Enabled() {
		return "", ErrDisabled
	}
	if !imdbRe.MatchString(imdb) {
		return "", ErrNotFound
	}
	kept, _ := c.cache.Get("find:" + imdb)
	f, ok := kept.(found)
	if !ok {
		var err error
		if f, err = c.ask(ctx, imdb); err != nil {
			return "", err
		}
	}
	_, name, err := f.pick(typ == "series")
	return strings.TrimSpace(name), err
}

// Details returns the enriched information of a Stremio title.
func (c *Client) Details(ctx context.Context, typ, id string) (*Details, error) {
	ref, err := c.Resolve(ctx, typ, id)
	if err != nil {
		return nil, err
	}
	kind := "movie"
	extras := "credits,release_dates,videos,images,watch/providers,external_ids"
	if ref.Series {
		kind = "tv"
		extras = "credits,content_ratings,videos,images,watch/providers,external_ids"
	}
	key := fmt.Sprintf("details:%s:%d", kind, ref.ID)
	v, err := c.cached(ctx, key, 12*time.Hour, func(ctx context.Context) (any, error) {
		var raw detailJSON
		q := url.Values{
			"language": {"pt-BR"}, "append_to_response": {extras},
			"include_image_language": {"pt,en,null"}, "include_video_language": {"pt,en"},
		}
		if err := c.get(ctx, fmt.Sprintf("%s/%d", kind, ref.ID), q, &raw); err != nil {
			return nil, err
		}
		return raw.toDetails(ref), nil
	})
	if err != nil {
		return nil, err
	}
	return v.(*Details), nil
}

// Season returns the Portuguese names, synopses and images of a season's episodes.
func (c *Client) Season(ctx context.Context, typ, id string, season int) ([]Episode, error) {
	ref, err := c.Resolve(ctx, typ, id)
	if err != nil {
		return nil, err
	}
	if !ref.Series || season < 0 || season > 500 {
		return nil, ErrNotFound
	}
	key := fmt.Sprintf("season:%d:%d", ref.ID, season)
	v, err := c.cached(ctx, key, 12*time.Hour, func(ctx context.Context) (any, error) {
		var raw struct {
			Episodes []struct {
				Season   int     `json:"season_number"`
				Episode  int     `json:"episode_number"`
				Name     string  `json:"name"`
				Overview string  `json:"overview"`
				Still    string  `json:"still_path"`
				AirDate  string  `json:"air_date"`
				Runtime  int     `json:"runtime"`
				Vote     float64 `json:"vote_average"`
			} `json:"episodes"`
		}
		if err := c.get(ctx, fmt.Sprintf("tv/%d/season/%d", ref.ID, season), url.Values{"language": {"pt-BR"}}, &raw); err != nil {
			return nil, err
		}
		out := make([]Episode, 0, len(raw.Episodes))
		for _, e := range raw.Episodes {
			out = append(out, Episode{
				Season: e.Season, Episode: e.Episode, Name: e.Name, Overview: e.Overview,
				Still: image("w300", e.Still), Released: e.AirDate, Runtime: e.Runtime, Rating: round1(e.Vote),
			})
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]Episode), nil
}

type named struct {
	Name string `json:"name"`
}

type personJSON struct {
	ID        int    `json:"id"`
	Name      string `json:"name"`
	Character string `json:"character"`
	Job       string `json:"job"`
	Profile   string `json:"profile_path"`
}

type imageJSON struct {
	Path string  `json:"file_path"`
	Lang string  `json:"iso_639_1"`
	Vote float64 `json:"vote_average"`
}

type companyJSON struct {
	Name    string `json:"name"`
	Logo    string `json:"logo_path"`
	Country string `json:"origin_country"`
}

type providerJSON struct {
	Name string `json:"provider_name"`
	Logo string `json:"logo_path"`
}

type detailJSON struct {
	Title         string        `json:"title"`
	Name          string        `json:"name"`
	OriginalTitle string        `json:"original_title"`
	OriginalName  string        `json:"original_name"`
	Overview      string        `json:"overview"`
	Tagline       string        `json:"tagline"`
	Runtime       int           `json:"runtime"`
	EpisodeRun    []int         `json:"episode_run_time"`
	Vote          float64       `json:"vote_average"`
	Votes         int           `json:"vote_count"`
	ReleaseDate   string        `json:"release_date"`
	FirstAir      string        `json:"first_air_date"`
	Genres        []named       `json:"genres"`
	CreatedBy     []named       `json:"created_by"`
	Companies     []companyJSON `json:"production_companies"`
	Networks      []companyJSON `json:"networks"`
	OriginalLang  string        `json:"original_language"`
	Spoken        []struct {
		Code string `json:"iso_639_1"`
	} `json:"spoken_languages"`
	Budget      int64  `json:"budget"`
	Revenue     int64  `json:"revenue"`
	Status      string `json:"status"`
	Episodes    int    `json:"number_of_episodes"`
	LastAirDate string `json:"last_air_date"`
	Collection  *struct {
		ID       int    `json:"id"`
		Name     string `json:"name"`
		Poster   string `json:"poster_path"`
		Backdrop string `json:"backdrop_path"`
	} `json:"belongs_to_collection"`
	Poster      string `json:"poster_path"`
	Backdrop    string `json:"backdrop_path"`
	Seasons     int    `json:"number_of_seasons"`
	IMDbID      string `json:"imdb_id"`
	ExternalIDs struct {
		IMDbID string `json:"imdb_id"`
	} `json:"external_ids"`
	Credits struct {
		Cast []personJSON `json:"cast"`
		Crew []personJSON `json:"crew"`
	} `json:"credits"`
	Releases struct {
		Results []struct {
			Country string `json:"iso_3166_1"`
			Dates   []struct {
				Cert string `json:"certification"`
			} `json:"release_dates"`
		} `json:"results"`
	} `json:"release_dates"`
	Ratings struct {
		Results []struct {
			Country string `json:"iso_3166_1"`
			Rating  string `json:"rating"`
		} `json:"results"`
	} `json:"content_ratings"`
	Videos struct {
		Results []struct {
			Key      string `json:"key"`
			Name     string `json:"name"`
			Site     string `json:"site"`
			Type     string `json:"type"`
			Lang     string `json:"iso_639_1"`
			Official bool   `json:"official"`
		} `json:"results"`
	} `json:"videos"`
	Images struct {
		Logos     []imageJSON `json:"logos"`
		Backdrops []imageJSON `json:"backdrops"`
		Posters   []imageJSON `json:"posters"`
	} `json:"images"`
	Providers struct {
		Results map[string]struct {
			Link     string         `json:"link"`
			Flatrate []providerJSON `json:"flatrate"`
			Free     []providerJSON `json:"free"`
			Ads      []providerJSON `json:"ads"`
			Rent     []providerJSON `json:"rent"`
			Buy      []providerJSON `json:"buy"`
		} `json:"results"`
	} `json:"watch/providers"`
}

func image(size, path string) string {
	if path == "" {
		return ""
	}
	return img + size + path
}

func round1(v float64) float64 { return float64(int(v*10+0.5)) / 10 }

// bestImage prefers Portuguese, then English, then images without text.
func bestImage(list []imageJSON, langs ...string) string {
	for _, l := range langs {
		best, score := "", -1.0
		for _, im := range list {
			if im.Lang == l && im.Vote > score {
				best, score = im.Path, im.Vote
			}
		}
		if best != "" {
			return best
		}
	}
	return ""
}

// scenes returns the best rated pictures without text, but the one already in
// use as the backdrop.
func scenes(list []imageJSON, backdrop string) []string {
	clean := slices.Clone(list)
	slices.SortStableFunc(clean, func(a, b imageJSON) int { return cmp.Compare(b.Vote, a.Vote) })
	var out []string
	for _, im := range clean {
		if u := image("w1280", im.Path); im.Lang == "" && u != "" && u != backdrop && len(out) < maxScenes {
			out = append(out, u)
		}
	}
	return out
}

const maxScenes = 4

func (r *detailJSON) toDetails(ref Ref) *Details {
	d := &Details{
		TMDBID: ref.ID, Type: "movie", Title: r.Title, OriginalTitle: r.OriginalTitle, Overview: r.Overview,
		Tagline: r.Tagline, Runtime: r.Runtime, Rating: round1(r.Vote), Votes: r.Votes, Released: r.ReleaseDate,
		Genres: []string{}, Signature: []string{}, Writers: []string{}, Cast: []Person{}, Providers: []Provider{},
		Seasons: r.Seasons, IMDbID: r.IMDbID, SpokenLanguages: []string{}, Companies: []Company{},
		OriginalLanguage: r.OriginalLang, Budget: r.Budget, Revenue: r.Revenue, Status: r.Status,
		Episodes: r.Episodes, LastAirDate: r.LastAirDate,
	}
	for _, l := range r.Spoken {
		if l.Code != "" && !slices.Contains(d.SpokenLanguages, l.Code) {
			d.SpokenLanguages = append(d.SpokenLanguages, l.Code)
		}
	}
	if c := r.Collection; c != nil && c.Name != "" {
		d.Collection = &Collection{ID: c.ID, Name: c.Name, Poster: image("w342", c.Poster), Backdrop: image("w780", c.Backdrop)}
	}
	// Série: o canal primeiro, depois os estúdios.
	for _, list := range [][]companyJSON{r.Networks, r.Companies} {
		for _, c := range list {
			if c.Name == "" || len(d.Companies) >= 8 || slices.ContainsFunc(d.Companies, func(x Company) bool { return x.Name == c.Name }) {
				continue
			}
			d.Companies = append(d.Companies, Company{Name: c.Name, Logo: image("w185", c.Logo), Country: c.Country})
		}
	}
	if ref.Series {
		d.Type, d.Title, d.OriginalTitle, d.Released = "series", r.Name, r.OriginalName, r.FirstAir
		if len(r.EpisodeRun) > 0 {
			d.Runtime = r.EpisodeRun[0]
		}
	}
	if d.IMDbID == "" {
		d.IMDbID = r.ExternalIDs.IMDbID
	}
	if d.OriginalTitle == d.Title {
		d.OriginalTitle = ""
	}
	if len(d.Released) >= 4 {
		d.Year = d.Released[:4]
	}
	for _, g := range r.Genres {
		d.Genres = append(d.Genres, g.Name)
	}
	seen := map[string]bool{}
	for _, p := range r.Credits.Crew {
		switch {
		case p.Job == "Director" && len(d.Signature) < 2 && !seen["d"+p.Name]:
			seen["d"+p.Name] = true
			d.Signature = append(d.Signature, p.Name)
		case (p.Job == "Screenplay" || p.Job == "Writer" || p.Job == "Story") && len(d.Writers) < 2 && !seen["w"+p.Name]:
			seen["w"+p.Name] = true
			d.Writers = append(d.Writers, p.Name)
		}
	}
	if len(d.Signature) == 0 {
		for _, c := range r.CreatedBy {
			if len(d.Signature) < 2 {
				d.Signature = append(d.Signature, c.Name)
			}
		}
	}
	if len(r.Companies) > 0 {
		d.Studio = r.Companies[0].Name
	} else if len(r.Networks) > 0 {
		d.Studio = r.Networks[0].Name
	}
	for i, p := range r.Credits.Cast {
		if i >= 20 {
			break
		}
		d.Cast = append(d.Cast, Person{ID: p.ID, Name: p.Name, Role: p.Character, Photo: image("w276_and_h350_face", p.Profile)})
	}
	for _, res := range r.Releases.Results {
		if res.Country == "BR" {
			for _, dt := range res.Dates {
				if dt.Cert != "" {
					d.Certification = dt.Cert
					break
				}
			}
		}
	}
	for _, res := range r.Ratings.Results {
		if res.Country == "BR" && res.Rating != "" {
			d.Certification = res.Rating
		}
	}
	d.Trailers = r.trailers()
	if len(d.Trailers) > 0 {
		d.Trailer = d.Trailers[0].ID
	}
	d.Poster = image("w500", firstNonEmpty(bestImage(r.Images.Posters, "pt"), r.Poster))
	d.PosterClean = image("w780", bestImage(r.Images.Posters, ""))
	d.Backdrop = image("w1280", firstNonEmpty(bestImage(r.Images.Backdrops, ""), r.Backdrop))
	d.Scenes = scenes(r.Images.Backdrops, d.Backdrop)
	d.Logo = image("w500", bestImage(r.Images.Logos, "pt", "en", ""))
	if br, ok := r.Providers.Results["BR"]; ok {
		d.ProvidersLink = br.Link
		add := func(list []providerJSON, kind string) {
			for _, p := range list {
				dup := false
				for _, x := range d.Providers {
					dup = dup || x.Name == p.Name
				}
				if !dup {
					d.Providers = append(d.Providers, Provider{Name: p.Name, Logo: image("w92", p.Logo), Kind: kind})
				}
			}
		}
		add(br.Flatrate, "flatrate")
		add(br.Free, "free")
		add(br.Ads, "ads")
		add(br.Rent, "rent")
		add(br.Buy, "buy")
	}
	return d
}

// trailers returns the videos of a title that are a trailer: official
// Portuguese first, then any Portuguese, then English.
func (r *detailJSON) trailers() []Video {
	type scored struct {
		Video
		score int
	}
	var list []scored
	for _, v := range r.Videos.Results {
		if v.Site != "YouTube" || v.Key == "" || (v.Type != "Trailer" && v.Type != "Teaser") {
			continue
		}
		score := 0
		if v.Lang == "pt" {
			score += 4
		}
		if v.Type == "Trailer" {
			score += 2
		}
		if v.Official {
			score++
		}
		list = append(list, scored{Video{ID: v.Key, Name: v.Name, Language: v.Lang}, score})
	}
	slices.SortStableFunc(list, func(a, b scored) int { return b.score - a.score })
	out := make([]Video, 0, len(list))
	for _, v := range list {
		out = append(out, v.Video)
	}
	return out
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if s != "" {
			return s
		}
	}
	return ""
}

type cachedErr struct{ err error }

// cached runs load once per key (concurrent callers share it) and keeps the
// answer for ttl; "not found" answers are kept for an hour. After its ttl an
// answer is still given at once for a week, renewed in the background.
func (c *Client) cached(ctx context.Context, key string, ttl time.Duration, load func(context.Context) (any, error)) (any, error) {
	old, fresh, have := c.cache.GetStale(key)
	if ce, isErr := old.(cachedErr); isErr {
		return nil, ce.err
	}
	if have && fresh {
		return old, nil
	}
	ch := c.group.DoChan(key, func() (any, error) {
		lctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 12*time.Second)
		defer cancel()
		v, err := load(lctx)
		switch {
		case errors.Is(err, ErrNotFound):
			c.cache.Set(key, cachedErr{err}, time.Hour)
		case err == nil:
			c.cache.SetStale(key, v, ttl, 7*24*time.Hour)
		}
		return v, err
	})
	if have {
		return old, nil
	}
	select {
	case <-ctx.Done():
		return nil, ctx.Err()
	case r := <-ch:
		return r.Val, r.Err
	}
}

// get calls TMDB, starting with the key that answered last; a refused or
// rate-limited key passes the call to the next one.
func (c *Client) get(ctx context.Context, path string, q url.Values, out any) error {
	if !c.Enabled() {
		return ErrDisabled
	}
	start := int(c.pref.Load())
	var last error = errors.New("tmdb unavailable")
	for i := range c.keys {
		n := (start + i) % len(c.keys)
		qq := url.Values{}
		for k, v := range q {
			qq[k] = v
		}
		qq.Set("api_key", c.keys[n])
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, Base+path+"?"+qq.Encode(), nil)
		if err != nil {
			return err
		}
		req.Header.Set("Accept", "application/json")
		resp, err := c.http.Do(req)
		if err != nil {
			last = errors.New("tmdb unreachable") // never echo the URL: it carries the key
			continue
		}
		body, rerr := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		switch {
		case resp.StatusCode == http.StatusNotFound:
			return ErrNotFound
		case resp.StatusCode == 401 || resp.StatusCode == 403 || resp.StatusCode == 429 || resp.StatusCode >= 500:
			last = fmt.Errorf("tmdb answered HTTP %d", resp.StatusCode)
			continue
		case resp.StatusCode != http.StatusOK || rerr != nil:
			return fmt.Errorf("tmdb answered HTTP %d", resp.StatusCode)
		}
		c.pref.Store(int32(n))
		if err := json.Unmarshal(body, out); err != nil {
			return errors.New("tmdb: invalid answer")
		}
		return nil
	}
	return last
}

// TrendingItem is a title of the week's trending list (the profile picker's backdrop).
type TrendingItem struct {
	Title    string   `json:"title"`
	Type     string   `json:"type"` // movie or series
	Year     string   `json:"year,omitempty"`
	Backdrop string   `json:"backdrop"`
	Poster   string   `json:"poster"`
	Overview string   `json:"overview,omitempty"`
	Genres   []string `json:"genres,omitempty"`
	Position int      `json:"position"`
}

// genreNames: TMDB genre ids (movies and TV) in Portuguese.
var genreNames = map[int]string{
	28: "Ação", 12: "Aventura", 16: "Animação", 35: "Comédia", 80: "Crime", 99: "Documentário", 18: "Drama",
	10751: "Família", 14: "Fantasia", 36: "História", 27: "Terror", 10402: "Música", 9648: "Mistério",
	10749: "Romance", 878: "Ficção científica", 10770: "Filme de TV", 53: "Suspense", 10752: "Guerra",
	37: "Faroeste", 10759: "Ação e aventura", 10762: "Infantil", 10763: "Jornalismo", 10764: "Reality",
	10765: "Ficção e fantasia", 10766: "Novela", 10767: "Talk show", 10768: "Guerra e política",
}

// Trending returns the week's trending movies and series (pt-BR), cached for 6 hours.
func (c *Client) Trending(ctx context.Context) ([]TrendingItem, error) {
	v, err := c.cached(ctx, "trending:week", 6*time.Hour, func(ctx context.Context) (any, error) {
		var raw struct {
			Results []struct {
				MediaType    string `json:"media_type"`
				Title        string `json:"title"`
				Name         string `json:"name"`
				ReleaseDate  string `json:"release_date"`
				FirstAirDate string `json:"first_air_date"`
				Backdrop     string `json:"backdrop_path"`
				Poster       string `json:"poster_path"`
				Overview     string `json:"overview"`
				GenreIDs     []int  `json:"genre_ids"`
				Adult        bool   `json:"adult"`
			} `json:"results"`
		}
		if err := c.get(ctx, "trending/all/week", url.Values{"language": {"pt-BR"}}, &raw); err != nil {
			return nil, err
		}
		out := []TrendingItem{}
		for _, x := range raw.Results {
			if (x.MediaType != "movie" && x.MediaType != "tv") || x.Backdrop == "" || x.Poster == "" || x.Adult {
				continue
			}
			it := TrendingItem{
				Title: firstNonEmpty(x.Title, x.Name), Type: "movie",
				Backdrop: image("w1280", x.Backdrop), Poster: image("w780", x.Poster),
				Overview: x.Overview, Position: len(out) + 1,
			}
			if x.MediaType == "tv" {
				it.Type = "series"
			}
			if d := firstNonEmpty(x.ReleaseDate, x.FirstAirDate); len(d) >= 4 {
				it.Year = d[:4]
			}
			for _, g := range x.GenreIDs {
				if n, ok := genreNames[g]; ok && len(it.Genres) < 3 {
					it.Genres = append(it.Genres, n)
				}
			}
			out = append(out, it)
			if len(out) == 20 {
				break
			}
		}
		return out, nil
	})
	if err != nil {
		return nil, err
	}
	return v.([]TrendingItem), nil
}
