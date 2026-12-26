// Package trailers finds the trailer of a title in forms every screen can
// play: the YouTube videos that may be shown inside another site, and a plain
// video file, for the screens whose browser is too old for the YouTube player
// (an LG TV up to 2020).
package trailers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/version"
)

// The sites asked (tests point them to a fake server).
var (
	YouTube = "https://www.youtube.com"
	IMDb    = "https://caching.graphql.imdb.com/"
)

// Trailer is one video a screen may play.
type Trailer struct {
	Kind     string `json:"kind"`               // youtube or file
	ID       string `json:"id,omitempty"`       // youtube: the video
	URL      string `json:"url,omitempty"`      // file: the video on its own site
	Relay    string `json:"relay,omitempty"`    // file: the same passing through this server, for screens that refuse the site
	Language string `json:"language,omitempty"` // ISO 639-1, when known
	Seconds  int    `json:"seconds,omitempty"`
}

// Kinds of trailer.
const (
	KindYouTube = "youtube"
	KindFile    = "file"
)

// Title is what is known of the title whose trailer is wanted.
type Title struct {
	IMDb   string  // tt0133093
	Videos []Video // the YouTube trailers known for it, the best first
}

// Video is a YouTube video.
type Video struct{ ID, Language string }

const (
	maxVideos  = 5                // YouTube videos checked per title
	checkTime  = 3 * time.Second  // a slow check does not hold the trailer
	fileTime   = 5 * time.Second  // nor does a slow site
	keepCheck  = 24 * time.Hour   // whether YouTube lets a video play elsewhere
	keepFile   = 6 * time.Hour    // the address of a file, when it does not say how long it lasts
	keepNone   = 12 * time.Hour   // "there is no file"
	keepFailed = 2 * time.Minute  // the site did not answer
	fileSpare  = 30 * time.Minute // an address about to expire is not handed out
)

var (
	youtubeID = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)
	imdbID    = regexp.MustCompile(`^tt\d{1,12}$`)
)

// ValidID reports whether id looks like a YouTube video.
func ValidID(id string) bool { return youtubeID.MatchString(id) }

// Finder finds trailers, keeping the answers in memory. The videos themselves
// never pass through here.
type Finder struct {
	http  *http.Client
	cache *cache.Cache[any]
	group singleflight.Group
}

// New creates a Finder.
func New(client *http.Client) *Finder {
	return &Finder{http: client, cache: cache.New[any](3000)}
}

// Find returns the trailers of a title, the best first: the Portuguese ones,
// then the file (it opens faster and has nothing of another site on top),
// then the others. It never fails: a site that does not answer is left out.
func (f *Finder) Find(ctx context.Context, t Title) []Trailer {
	videos := make([]Video, 0, maxVideos)
	seen := map[string]bool{}
	for _, v := range t.Videos {
		if ValidID(v.ID) && !seen[v.ID] && len(videos) < maxVideos {
			seen[v.ID] = true
			videos = append(videos, v)
		}
	}
	plays := make([]bool, len(videos))
	var file *Trailer
	var wg sync.WaitGroup
	for i, v := range videos {
		wg.Go(func() { plays[i] = f.embeddable(ctx, v.ID) })
	}
	if imdbID.MatchString(t.IMDb) {
		wg.Go(func() { file = f.file(ctx, t.IMDb) })
	}
	wg.Wait()
	out := []Trailer{}
	add := func(portuguese bool) {
		for i, v := range videos {
			if plays[i] && (v.Language == "pt") == portuguese {
				out = append(out, Trailer{Kind: KindYouTube, ID: v.ID, Language: v.Language})
			}
		}
	}
	add(true)
	if file != nil {
		out = append(out, *file)
	}
	add(false)
	return out
}

// embeddable asks YouTube whether a video still exists and may be shown in
// other sites. No answer counts as yes: the screen moves on by itself when a
// video does not open.
func (f *Finder) embeddable(ctx context.Context, id string) bool {
	key := "yt:" + id
	if v, ok := f.cache.Get(key); ok {
		return v.(bool)
	}
	v, _, _ := f.group.Do(key, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), checkTime)
		defer cancel()
		q := url.Values{"format": {"json"}, "url": {"https://www.youtube.com/watch?v=" + id}}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, YouTube+"/oembed?"+q.Encode(), nil)
		if err != nil {
			return true, nil
		}
		resp, err := f.http.Do(req)
		if err != nil {
			return true, nil
		}
		defer resp.Body.Close()
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64<<10))
		switch resp.StatusCode {
		case http.StatusOK:
			f.cache.Set(key, true, keepCheck)
			return true, nil
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusBadRequest: // not elsewhere, private, gone
			f.cache.Set(key, false, keepCheck)
			return false, nil
		}
		return true, nil
	})
	return v.(bool)
}

// file returns the trailer IMDb has of a title as a plain video, or nil.
func (f *Finder) file(ctx context.Context, id string) *Trailer {
	key := "file:" + id
	if v, ok := f.cache.Get(key); ok {
		return v.(*Trailer)
	}
	v, _, _ := f.group.Do(key, func() (any, error) {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), fileTime)
		defer cancel()
		t, err := f.askIMDb(ctx, id)
		keep := keepNone
		switch {
		case err != nil:
			keep = keepFailed
		case t != nil:
			keep = lasts(t.URL)
			if keep <= 0 {
				return t, nil
			}
		}
		f.cache.Set(key, t, keep)
		return t, nil
	})
	return v.(*Trailer)
}

const imdbQuery = `query Trailer($id: ID!) { title(id: $id) { latestTrailer { runtime { value } playbackURLs { videoDefinition videoMimeType url } } } }`

func (f *Finder) askIMDb(ctx context.Context, id string) (*Trailer, error) {
	var r struct {
		Data struct {
			Title *struct {
				LatestTrailer *struct {
					Runtime struct {
						Value int `json:"value"`
					} `json:"runtime"`
					PlaybackURLs []struct {
						Definition string `json:"videoDefinition"`
						MimeType   string `json:"videoMimeType"`
						URL        string `json:"url"`
					} `json:"playbackURLs"`
				} `json:"latestTrailer"`
			} `json:"title"`
		} `json:"data"`
	}
	if err := f.ask(ctx, IMDb, map[string]any{"query": imdbQuery, "variables": map[string]string{"id": id}}, &r); err != nil {
		return nil, err
	}
	if r.Data.Title == nil || r.Data.Title.LatestTrailer == nil {
		return nil, nil
	}
	v := r.Data.Title.LatestTrailer
	best, score := "", 0
	for _, u := range v.PlaybackURLs {
		if s := quality(u.Definition); u.MimeType == "MP4" && s > score && isHTTPS(u.URL) {
			best, score = u.URL, s
		}
	}
	if best == "" {
		return nil, nil
	}
	return &Trailer{Kind: KindFile, URL: best, Seconds: v.Runtime.Value}, nil
}

// quality prefers 720p: it opens fast and is sharp enough behind the page of
// a title on a TV.
func quality(def string) int {
	n, _ := strconv.Atoi(digits.FindString(def))
	switch {
	case n == 720:
		return 5
	case n == 1080:
		return 4
	case n == 480:
		return 3
	case n > 1080:
		return 1
	}
	return 2
}

var digits = regexp.MustCompile(`\d+`)

func isHTTPS(s string) bool {
	u, err := url.Parse(s)
	return err == nil && u.Scheme == "https" && u.Host != ""
}

// lasts returns for how long an address may be handed out: signed ones say
// when they end (Expires).
func lasts(s string) time.Duration {
	u, err := url.Parse(s)
	if err != nil {
		return 0
	}
	end, err := strconv.ParseInt(u.Query().Get("Expires"), 10, 64)
	if err != nil {
		return keepFile
	}
	return min(time.Until(time.Unix(end, 0))-fileSpare, keepFile)
}

func (f *Finder) ask(ctx context.Context, address string, body, out any) error {
	b, err := json.Marshal(body)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(b))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", version.UserAgent())
	resp, err := f.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("status %d", resp.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(out); err != nil {
		return errors.Join(errors.New("bad answer"), err)
	}
	return nil
}
