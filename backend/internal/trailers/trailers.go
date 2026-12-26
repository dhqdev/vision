// Package trailers finds the trailers of a title that a page can show: the
// YouTube videos that still exist and may play inside another site.
package trailers

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"

	"github.com/dhqdev/vision/backend/internal/cache"
)

// YouTube is the site asked (tests point it to a fake server).
var YouTube = "https://www.youtube.com"

// Trailer is a YouTube video a screen may play.
type Trailer struct {
	ID       string `json:"id"`
	Language string `json:"language,omitempty"` // ISO 639-1, when known
}

const (
	maxVideos = 5               // videos checked per title
	checkTime = 3 * time.Second // a slow check does not hold the trailer
	keepCheck = 24 * time.Hour  // whether YouTube lets a video play elsewhere
)

var youtubeID = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)

// ValidID reports whether id looks like a YouTube video.
func ValidID(id string) bool { return youtubeID.MatchString(id) }

// Finder finds trailers, keeping the answers in memory. The videos themselves
// never pass through here.
type Finder struct {
	http  *http.Client
	cache *cache.Cache[bool]
	group singleflight.Group
}

// New creates a Finder.
func New(client *http.Client) *Finder {
	return &Finder{http: client, cache: cache.New[bool](3000)}
}

// Find returns the known trailers of a title that play, the best first: the
// Portuguese ones, then the others. It never fails: a video YouTube says
// nothing about stays in the list.
func (f *Finder) Find(ctx context.Context, known []Trailer) []Trailer {
	videos := make([]Trailer, 0, maxVideos)
	seen := map[string]bool{}
	for _, v := range known {
		if ValidID(v.ID) && !seen[v.ID] && len(videos) < maxVideos {
			seen[v.ID] = true
			videos = append(videos, v)
		}
	}
	plays := make([]bool, len(videos))
	var wg sync.WaitGroup
	for i, v := range videos {
		wg.Go(func() { plays[i] = f.embeddable(ctx, v.ID) })
	}
	wg.Wait()
	out := []Trailer{}
	for _, portuguese := range []bool{true, false} {
		for i, v := range videos {
			if plays[i] && (v.Language == "pt") == portuguese {
				out = append(out, v)
			}
		}
	}
	return out
}

// embeddable asks YouTube whether a video still exists and may be shown in
// other sites. No answer counts as yes: the screen moves on by itself when a
// video does not open.
func (f *Finder) embeddable(ctx context.Context, id string) bool {
	if v, ok := f.cache.Get(id); ok {
		return v
	}
	v, _, _ := f.group.Do(id, func() (any, error) {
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
			f.cache.Set(id, true, keepCheck)
			return true, nil
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusBadRequest: // not elsewhere, private, gone
			f.cache.Set(id, false, keepCheck)
			return false, nil
		}
		return true, nil
	})
	return v.(bool)
}
