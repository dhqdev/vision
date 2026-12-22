package httpapi

import (
	"context"
	"math"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/aggregator"
	"github.com/dhqdev/vision/backend/internal/routing"
	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

// How long /api/streams waits for the same channel in the other add-ons: a
// moment when the channel's own add-on already has a source that plays, longer
// when it has none (then the fallbacks are all there is).
const (
	fallbackWaitWithSource = 1200 * time.Millisecond
	fallbackWaitNoSource   = 7 * time.Second
	// The whole search (catalogs + streams of each match) never runs longer.
	fallbackSearchLimit = 9 * time.Second
	// Found fallbacks are reused for a while: zapping back to a channel, or
	// retrying it, gets them at once.
	fallbackCacheTTL = 10 * time.Minute
	fallbackCacheMax = 500
	// How long the channel's own add-on has to answer once the very same
	// channel was found, with a source, in another one.
	liveSourceWait = 3 * time.Second
	sameChannel    = 0.95 // name similarity: not just a regional variant
)

// channelFallback is the same channel found in another add-on, with its raw
// streams (described, with fresh signed links, on every response).
type channelFallback struct {
	match   aggregator.ChannelMatch
	streams []stremio.Stream
}

type fallbackEntry struct {
	found []channelFallback
	at    time.Time
}

// fallbackCache keeps the channel searches of the last minutes, per viewer
// (each one has their own add-ons) and channel.
type fallbackCache struct {
	mu      sync.Mutex
	entries map[string]fallbackEntry
	// searches running now: a second request for the same channel waits for it.
	running map[string][]chan []channelFallback
}

func newFallbackCache() *fallbackCache {
	return &fallbackCache{entries: map[string]fallbackEntry{}, running: map[string][]chan []channelFallback{}}
}

var liveFallbacks = newFallbackCache()

// findChannelFallbacks looks for the channel in the other add-ons of the
// section in the background. The channel receives the result once (nil when
// nothing was found); the search outlives the request, so a later request
// finds it in the cache.
func (s *Server) findChannelFallbacks(ctx context.Context, who string, list []addons.Installed, section, id, name string) <-chan []channelFallback {
	key := who + "\x00" + section + "\x00" + id + "\x00" + name
	return liveFallbacks.get(ctx, key, func(bg context.Context) []channelFallback {
		return s.searchChannelFallbacks(bg, list, section, id, name)
	})
}

// get answers from the cache, joins a search already running for the same
// key, or starts one (detached from the request, with its own time limit).
func (c *fallbackCache) get(ctx context.Context, key string, search func(context.Context) []channelFallback) <-chan []channelFallback {
	out := make(chan []channelFallback, 1)
	c.mu.Lock()
	if e, ok := c.entries[key]; ok && time.Since(e.at) < fallbackCacheTTL {
		c.mu.Unlock()
		out <- e.found
		return out
	}
	if waiting, ok := c.running[key]; ok {
		c.running[key] = append(waiting, out)
		c.mu.Unlock()
		return out
	}
	c.running[key] = []chan []channelFallback{out}
	c.mu.Unlock()

	go func() {
		bg, cancel := context.WithTimeout(context.WithoutCancel(ctx), fallbackSearchLimit)
		defer cancel()
		found := search(bg)
		c.mu.Lock()
		defer c.mu.Unlock()
		if len(c.entries) >= fallbackCacheMax {
			for k, e := range c.entries {
				if time.Since(e.at) >= fallbackCacheTTL || len(c.entries) >= fallbackCacheMax {
					delete(c.entries, k)
				}
			}
		}
		c.entries[key] = fallbackEntry{found: found, at: time.Now()}
		for _, ch := range c.running[key] {
			ch <- found
		}
		delete(c.running, key)
	}()
	return out
}

// stopWhenFound passes the fallbacks along and, when they have the very same
// channel, calls stop once wait has passed since now.
func stopWhenFound(ctx context.Context, in <-chan []channelFallback, wait time.Duration, stop func()) <-chan []channelFallback {
	out := make(chan []channelFallback, 1)
	limit := time.NewTimer(wait)
	go func() {
		defer limit.Stop()
		var found []channelFallback
		select {
		case found = <-in:
		case <-ctx.Done():
			// The answer may still wait a moment for the search.
			out <- <-in
			return
		}
		out <- found
		if !slices.ContainsFunc(found, func(f channelFallback) bool {
			return f.match.Score >= sameChannel && slices.ContainsFunc(f.streams, func(st stremio.Stream) bool { return st.URL != "" })
		}) {
			return
		}
		select {
		case <-limit.C:
			stop()
		case <-ctx.Done():
		}
	}()
	return out
}

// searchChannelFallbacks finds the channel in the other add-ons of the section
// and asks each match for its streams (all at the same time), best name first.
func (s *Server) searchChannelFallbacks(ctx context.Context, list []addons.Installed, section, id, name string) []channelFallback {
	matches := s.Agg.SameChannel(ctx, list, section, name, "", 5)
	ch := make(chan channelFallback, len(matches))
	n := 0
	for _, m := range matches {
		if m.Meta.ID == id {
			continue // the item being played
		}
		n++
		go func(m aggregator.ChannelMatch) {
			sctx, cancel := context.WithTimeout(ctx, 5*time.Second)
			defer cancel()
			st, _ := s.Agg.StreamsOf(sctx, m.Addon, m.Meta.Type, m.Meta.ID)
			ch <- channelFallback{match: m, streams: st}
		}(m)
	}
	out := make([]channelFallback, 0, n)
	for range n {
		if f := <-ch; len(f.streams) > 0 {
			out = append(out, f)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].match.Score > out[j].match.Score })
	return out
}

// describeFallbacks turns the found channels into stream items (up to three
// streams each), scored below any original source.
func (s *Server) describeFallbacks(found []channelFallback, opts streaming.DescribeOptions) []StreamItem {
	items := []StreamItem{}
	for _, x := range found {
		addon := aggregator.AddonRef{Key: x.match.Addon.Key, ID: x.match.Addon.Manifest.ID, Name: x.match.Addon.Manifest.Name, Logo: x.match.Addon.Manifest.Logo}
		score, _ := s.Router.Score(routing.Kind(x.match.Meta.Type), x.match.Addon.Key)
		for i, st := range x.streams {
			if i >= 3 {
				break
			}
			o := opts
			o.VideoID = x.match.Meta.ID
			pb := s.Signer.Describe(st, o)
			it := StreamItem{
				Addon: addon, Stream: st, Playback: pb, Info: streaming.ParseInfo(st), P2P: pb.Kind == streaming.KindTorrent,
				Playable: playable(pb), Fallback: &FallbackOf{Type: x.match.Meta.Type, ID: x.match.Meta.ID, Name: x.match.Meta.Name, Score: x.match.Score},
			}
			// Below any original source: 0.5 of the usual score, the best name match first.
			it.Score = math.Round(autoScore(it, score, 0)*0.5*x.match.Score*10) / 10
			items = append(items, it)
		}
	}
	return items
}
